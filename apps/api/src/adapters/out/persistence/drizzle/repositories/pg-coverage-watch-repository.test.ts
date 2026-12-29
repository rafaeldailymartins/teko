import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type SilentServer, startSilentServer } from '../../../../../../test/setup/silent-server.ts'
import { createDatabase, type Database, isConnectTimeoutError } from '../client.ts'
import {
  createPgCoverageVerifiedReader,
  createPgCoverageWatchRepository,
} from './pg-coverage-watch-repository.ts'

/** O SQL é testado contra o Postgres real em `test/integration/watch/coverage-watch.test.ts`. */
describe('cobertura com o banco sem responder no prazo', () => {
  let server: SilentServer
  let database: Database

  beforeEach(async () => {
    server = await startSilentServer()
    database = createDatabase({
      url: server.url,
      applicationName: 'teko-watch-test',
      maxConnections: 1,
      connectionTimeoutMs: 100,
    })
  })

  afterEach(async () => {
    await database.close()
    await server.close()
  })

  const gap = {
    family: 'rcte',
    from: '2026-12-03',
    sources: ['decreto-12012'],
    detectedAt: '2026-12-28T19:36:52.000Z',
    reason: 'Decreto nº 12.012',
  }

  it.each([
    ['sem lacuna', []],
    ['com lacuna', [gap]],
  ])('a marcação %s tenta mais uma vez e devolve o erro de prazo', async (_name, gaps) => {
    const error = await createPgCoverageWatchRepository(database.db)
      .markVerified({ verifiedAt: '2026-12-28', excludeFamilies: [], gaps })
      .catch((cause: unknown) => cause)
    expect(isConnectTimeoutError(error)).toBe(true)
    expect(server.connections()).toBe(2)
  })

  it('a leitura das datas tenta mais uma vez', async () => {
    const error = await createPgCoverageVerifiedReader(database.db)
      .listVerifiedAt()
      .catch((cause: unknown) => cause)
    expect(isConnectTimeoutError(error)).toBe(true)
    expect(server.connections()).toBe(2)
  })
})
