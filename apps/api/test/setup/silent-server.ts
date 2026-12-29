import { once } from 'node:events'
import { type AddressInfo, createServer, type Socket } from 'node:net'

export interface SilentServer {
  /** URL do Postgres apontando para o servidor. */
  readonly url: string
  /** Quantas conexões chegaram. */
  connections(): number
  close(): Promise<void>
}

/** Servidor que aceita a conexão e nunca responde, como o proxy do Neon enquanto o compute acorda. */
export async function startSilentServer(): Promise<SilentServer> {
  const sockets: Socket[] = []
  const server = createServer((socket) => {
    socket.on('error', () => {})
    sockets.push(socket)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return {
    url: `postgresql://u:p@127.0.0.1:${port}/teko`,
    connections: () => sockets.length,
    async close() {
      for (const socket of sockets) {
        socket.destroy()
      }
      server.close()
      await once(server, 'close')
    },
  }
}
