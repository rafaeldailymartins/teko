import { makeSignature } from 'better-auth/crypto'
import { describe, expect, it } from 'vitest'
import {
  parseDevSessionArgs,
  sessionCookieName,
  sessionEmail,
  signSessionToken,
} from './dev-session.ts'

describe('signSessionToken', () => {
  it('assina como o Better Auth (HMAC-SHA256 em base64, URL-encoded)', async () => {
    const secret = 'teste'.repeat(8)
    const token = 'abc_DEF-123'
    const expected = encodeURIComponent(`${token}.${await makeSignature(token, secret)}`)
    expect(signSessionToken(token, secret)).toBe(expected)
  })
})

describe('sessionCookieName', () => {
  it('usa o prefixo __Secure- só em https', () => {
    expect(sessionCookieName('teko', true)).toBe('__Secure-teko.session_token')
    expect(sessionCookieName('teko-stg', false)).toBe('teko-stg.session_token')
  })
})

describe('sessionEmail', () => {
  it('numera os usuários só quando há mais de um', () => {
    const args = { email: 'load@teko.localhost', name: 'Carga', country: 'BR' }
    expect(sessionEmail({ ...args, count: 1 }, 1)).toBe('load@teko.localhost')
    expect(sessionEmail({ ...args, count: 3 }, 2)).toBe('load+2@teko.localhost')
  })
})

describe('parseDevSessionArgs', () => {
  it('tem padrões para o usuário de desenvolvimento', () => {
    expect(parseDevSessionArgs([])).toEqual({
      email: 'dev@teko.localhost',
      name: 'Dev Tekó',
      country: 'BR',
      count: 1,
    })
  })

  it('aceita e-mail, nome e país', () => {
    expect(
      parseDevSessionArgs(['--email', 'e2e@teko.localhost', '--name', 'E2E', '--country', 'PT']),
    ).toEqual({ email: 'e2e@teko.localhost', name: 'E2E', country: 'PT', count: 1 })
  })

  it('aceita --count de 1 a 500', () => {
    expect(parseDevSessionArgs(['--count', '20']).count).toBe(20)
    for (const value of ['0', '501', '1.5', 'dez', '-1']) {
      expect(() => parseDevSessionArgs([`--count=${value}`])).toThrow('--count deve ser')
    }
    expect(() => parseDevSessionArgs(['--count', '2', '--email', 'sem-arroba'])).toThrow(
      '--email com @',
    )
  })

  it('erro de uso sai com o código 64', () => {
    expect(() => parseDevSessionArgs(['--country', 'brasil'])).toThrow(
      expect.objectContaining({ exitCode: 64 }),
    )
    expect(() => parseDevSessionArgs(['--outro'])).toThrow(
      expect.objectContaining({ exitCode: 64 }),
    )
  })
})
