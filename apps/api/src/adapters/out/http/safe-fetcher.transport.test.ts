import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import { type AddressInfo, createServer as createTcpServer, type LookupFunction } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BlockedRequestError } from '#app/ports/safe-fetcher.ts'
import {
  createSafeFetcher,
  nodeTransport,
  TLS_GROUPS,
  type TransportRequest,
} from './safe-fetcher.ts'

/**
 * Transporte real (`node:http`) contra um servidor local: a exceção http do portal antigo do SPED
 * (ADR 0028) passa por este caminho. O `lookup` dos testes devolve 127.0.0.1 para qualquer nome,
 * o que também prova que o transporte usa o `lookup` recebido (o do `SafeFetcher` é o validado).
 */

const BODY = 'conteúdo do guia'
let server: Server
let port = 0
let lastHeaders: IncomingHttpHeaders = {}

const loopback: LookupFunction = (_hostname, options, callback) => {
  if (options.all === true) {
    callback(null, [{ address: '127.0.0.1', family: 4 }])
  } else {
    callback(null, '127.0.0.1', 4)
  }
}

function request(path: string, maxBytes = 1024): TransportRequest {
  return {
    url: new URL(`http://fonte.test:${String(port)}${path}`),
    method: 'GET',
    headers: { 'user-agent': 'teko-teste' },
    maxBytes,
    signal: AbortSignal.timeout(5000),
    lookup: loopback,
  }
}

beforeAll(async () => {
  server = createServer((incoming, response) => {
    lastHeaders = incoming.headers
    if (incoming.url === '/grande-declarado') {
      response.writeHead(200, { 'content-length': '4096' })
      response.end('x'.repeat(4096))
      return
    }
    if (incoming.url === '/grande-em-partes') {
      response.writeHead(200)
      for (let part = 0; part < 8; part += 1) {
        response.write('y'.repeat(512))
      }
      response.end()
      return
    }
    response.writeHead(302, { location: '/estatico/guia.pdf', 'X-Teste': 'A' })
    response.end(BODY)
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve()
    })
  })
})

describe('nodeTransport em http', () => {
  it('devolve status, cabeçalhos minúsculos e corpo, pelo lookup recebido', async () => {
    const response = await nodeTransport(request('/arquivo/download/7233'))
    expect(response.status).toBe(302)
    expect(response.headers['location']).toBe('/estatico/guia.pdf')
    expect(response.headers['x-teste']).toBe('A')
    expect(new TextDecoder().decode(response.body)).toBe(BODY)
    expect(lastHeaders['user-agent']).toBe('teko-teste')
    expect(lastHeaders.host).toBe(`fonte.test:${String(port)}`)
  })

  it('recusa content-length acima do teto antes de ler o corpo', async () => {
    await expect(nodeTransport(request('/grande-declarado'))).rejects.toBeInstanceOf(
      BlockedRequestError,
    )
  })

  it('recusa corpo em partes que passa do teto', async () => {
    await expect(nodeTransport(request('/grande-em-partes'))).rejects.toThrow(/teto de 1024 bytes/)
  })
})

describe('createSafeFetcher com o transporte real', () => {
  it('desiste de um servidor que aceita a conexão e não responde, e diz o host e o prazo', async () => {
    const silent = createTcpServer(() => {})
    await new Promise<void>((resolve) => {
      silent.listen(0, '127.0.0.1', resolve)
    })
    const silentPort = String((silent.address() as AddressInfo).port)
    let attempts = 0
    const fetcher = createSafeFetcher({
      allowedHosts: ['fonte.test'],
      resolver: () => Promise.resolve([{ address: '161.148.164.31', family: 4 }]),
      transport: (sent) => {
        attempts += 1
        const url = new URL(`https://fonte.test:${silentPort}/`)
        return nodeTransport({ ...sent, url, lookup: loopback })
      },
      timeoutMs: 200,
    })
    try {
      await expect(fetcher.fetch({ url: 'https://fonte.test/' })).rejects.toThrow(
        'fonte.test não respondeu em 0.2 s',
      )
      expect(attempts).toBe(1)
    } finally {
      silent.close()
    }
  })
})

/** Bytes do ClientHello que o transporte manda a um servidor TCP que só escuta e fecha. */
async function captureClientHello(): Promise<Buffer> {
  let received = Buffer.alloc(0)
  const done = Promise.withResolvers<Buffer>()
  const tcp = createTcpServer((socket) => {
    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk])
      // Registro TLS: 5 bytes de cabeçalho, com o tamanho nos bytes 3 e 4.
      if (received.length >= 5 && received.length >= 5 + received.readUInt16BE(3)) {
        done.resolve(received)
        socket.destroy()
      }
    })
  })
  await new Promise<void>((resolve) => {
    tcp.listen(0, '127.0.0.1', resolve)
  })
  const tlsPort = (tcp.address() as AddressInfo).port
  const attempt = nodeTransport({
    ...request('/'),
    url: new URL(`https://fonte.test:${String(tlsPort)}/`),
  }).catch(() => undefined)
  const hello = await done.promise
  await attempt
  await new Promise<void>((resolve) => {
    tcp.close(() => {
      resolve()
    })
  })
  return hello
}

/** Grupos de `supported_groups` (0x000a) e de `key_share` (0x0033) de um ClientHello. */
function offeredGroups(record: Buffer): { supported: number[]; keyShares: number[] } {
  let at = 5 + 4 + 2 + 32 // registro, cabeçalho do handshake, versão, random
  at += 1 + record.readUInt8(at) // session id
  at += 2 + record.readUInt16BE(at) // cipher suites
  at += 1 + record.readUInt8(at) // compressão
  const end = at + 2 + record.readUInt16BE(at)
  at += 2
  const supported: number[] = []
  const keyShares: number[] = []
  while (at < end) {
    const type = record.readUInt16BE(at)
    const length = record.readUInt16BE(at + 2)
    const body = record.subarray(at + 4, at + 4 + length)
    if (type === 0x000a) {
      for (let i = 2; i < 2 + body.readUInt16BE(0); i += 2) supported.push(body.readUInt16BE(i))
    }
    if (type === 0x0033) {
      for (let i = 2; i < 2 + body.readUInt16BE(0); i += 4 + body.readUInt16BE(i + 2)) {
        keyShares.push(body.readUInt16BE(i))
      }
    }
    at += 4 + length
  }
  return { supported, keyShares }
}

describe('nodeTransport em https', () => {
  it('oferece só os grupos clássicos, e o ClientHello cabe num segmento', async () => {
    const hello = await captureClientHello()
    const { supported, keyShares } = offeredGroups(hello)
    const X25519 = 0x001d
    const P256 = 0x0017
    const P384 = 0x0018
    const X25519_MLKEM768 = 0x11ec
    expect(TLS_GROUPS).toBe('X25519:P-256:P-384')
    expect(supported).toEqual([X25519, P256, P384])
    expect(keyShares).not.toContain(X25519_MLKEM768)
    expect(keyShares).toContain(X25519)
    // Com o híbrido pós-quântico, ~1,8 KB: o reset do www.gov.br nos runners do GitHub.
    expect(hello.length).toBeLessThan(1200)
  })
})
