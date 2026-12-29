import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { tracePoolQueries } from './pg-tracing.ts'

/**
 * Pool do `pg` + Drizzle. Driver: `pg` 8.23.1 (node-postgres), a única escolha com suporte
 * documentado ao `attachDatabasePool` da Vercel e ao `drizzle-orm/node-postgres`; nenhum driver
 * Postgres do npm é publicado com proveniência (exceção registrada no ADR 0002).
 *
 * - Runtime na Vercel: URL do `-pooler` do Neon (PgBouncer, modo transação), role `teko_app`, com
 *   os timeouts gravados no role. Por isso nenhum `SET` de sessão: só `SET LOCAL` dentro de
 *   transação.
 * - Ingestão, seed e migrações: URL direta do owner.
 */

/** Sem `relations`: as consultas do Tekó são SQL explícito ou o query builder, sem a API relacional. */
export type DrizzleDb = NodePgDatabase

export interface DatabaseOptions {
  readonly url: string
  /** Conexões por instância (a Fluid compute roda várias invocações na mesma instância). */
  readonly maxConnections?: number
  /** Nome que aparece em `pg_stat_activity` (`teko-api`, `teko-cli`...). */
  readonly applicationName: string
  /** Fecha conexões ociosas depois de N ms (curto na Vercel, para a instância poder suspender). */
  readonly idleTimeoutMs?: number
  /** Prazo para abrir a conexão, ou para esperar uma livre no pool cheio (padrão: 15 s). */
  readonly connectionTimeoutMs?: number
}

export interface Database {
  readonly pool: pg.Pool
  readonly db: DrizzleDb
  close(): Promise<void>
}

/**
 * Padrões por instância: `{max: 3, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 15_000}`. Os
 * timeouts de consulta ficam no role. O prazo de conexão cobre o resume do Neon, que em geral leva
 * menos de 1 s, mas levou 10,4 s em 2026-12-29: com os 8 s de antes, a API respondia 500 e o
 * `mark-coverage` não marcava a produção.
 */
export const DEFAULT_MAX_CONNECTIONS = 3
const DEFAULT_IDLE_TIMEOUT_MS = 5000
const DEFAULT_CONNECTION_TIMEOUT_MS = 15_000

/**
 * Erros de conexão transitórios: `57P01` (`admin_shutdown`, o Neon encerrou a conexão ao suspender
 * o compute) e `ECONNRESET` (o socket caiu). Procurados também no `cause`, porque o Drizzle embrulha
 * o erro do `pg`.
 */
const TRANSIENT_CONNECTION_CODES: ReadonlySet<string> = new Set(['57P01', 'ECONNRESET'])

/**
 * Mensagem do `pg-pool` quando a conexão nova não abre no prazo; o erro não tem `code`. A espera por
 * uma conexão livre no pool cheio dá outra mensagem, e essa não se repete: só aumentaria a fila.
 */
const CONNECT_TIMEOUT_MESSAGE = 'Connection terminated due to connection timeout'

function someCause(error: unknown, matches: (current: Error) => boolean): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (matches(current)) {
      return true
    }
    current = current.cause
  }
  return false
}

/** A conexão nova não abriu no prazo (o Neon ainda acordava): nenhum comando chegou ao banco. */
export function isConnectTimeoutError(error: unknown): boolean {
  return someCause(error, (current) => current.message === CONNECT_TIMEOUT_MESSAGE)
}

export function isTransientConnectionError(error: unknown): boolean {
  return (
    isConnectTimeoutError(error) ||
    someCause(error, (current) => {
      const code: unknown = (current as { code?: unknown }).code
      return typeof code === 'string' && TRANSIENT_CONNECTION_CODES.has(code)
    })
  )
}

async function retryOnce<T>(
  run: () => Promise<T>,
  retryable: (error: unknown) => boolean,
): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!retryable(error)) {
      throw error
    }
    return run()
  }
}

/**
 * Retry único de uma leitura idempotente (plano, regras de CU-h, item 4): se a primeira tentativa
 * cair por erro de conexão transitório (a conexão do pool morreu com o scale-to-zero do Neon, ou a
 * nova não abriu no prazo), a leitura roda de novo, inteira, numa conexão nova. Só para leituras sem
 * efeito: uma escrita ou uma transação já confirmada pela metade nunca passa por aqui.
 */
export function retryTransientRead<T>(read: () => Promise<T>): Promise<T> {
  return retryOnce(read, isTransientConnectionError)
}

/**
 * Retry único só para a conexão que não abriu no prazo. Vale também para escrita, porque nada foi
 * executado; uma conexão que cai no meio do trabalho não passa por aqui.
 */
export function retryConnectTimeout<T>(run: () => Promise<T>): Promise<T> {
  return retryOnce(run, isConnectTimeoutError)
}

export function createDatabase(options: DatabaseOptions): Database {
  const pool = new pg.Pool({
    connectionString: options.url,
    max: options.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
    idleTimeoutMillis: options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS,
    application_name: options.applicationName,
  })
  // Um erro numa conexão ociosa (ex.: compute do Neon suspenso) não pode derrubar o processo: o
  // pool descarta a conexão, e a próxima query abre outra (com o `retryTransientRead` nas leituras).
  pool.on('error', () => {})
  tracePoolQueries(pool)
  const db = drizzle({ client: pool })
  let closed: Promise<void> | undefined
  return {
    pool,
    db,
    close: () => {
      closed ??= pool.end()
      return closed
    },
  }
}
