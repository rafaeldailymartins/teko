import { ErrorCode } from '@teko/shared/errors'
import { nextMidnightMs } from '#domain/shared/time-zone.ts'
import { ApplicationError } from '../errors.ts'
import type { Clock } from '../ports/clock.ts'
import {
  LlmError,
  LlmErrorKind,
  type LlmEvent,
  type LlmModel,
  type LlmRequest,
} from '../ports/llm-port.ts'
import { noopTelemetry, ProviderErrorStatus, type Telemetry } from '../ports/telemetry.ts'

/**
 * Cadeia de LLM com circuit breakers (`docs/architecture/backend.md`, "LLM, PII, prompt e tetos"):
 * Gemini primário → Gemini de fallback → Groq (ZDR). O fallback só acontece antes do primeiro
 * token; depois dele, uma falha encerra o stream com erro. Breaker por modelo:
 *
 * - 429 da cota diária: aberto até a meia-noite do Pacífico (renovação da cota do Gemini free);
 * - outro 429 (limite por minuto): aberto pelo prazo informado ou, sem ele, por 60 s;
 * - 3 falhas seguidas de 5xx, rede ou outro 4xx: aberto por 60 s.
 *
 * Com `zeroDataRetentionOnly` (usuário do EEE, Reino Unido ou Suíça), só os modelos com ZDR entram.
 * Cancelamento não conta como falha do modelo.
 */
const BREAKER_FAILURE_THRESHOLD = 3
export const BREAKER_OPEN_MS = 60_000
const QUOTA_RESET_TIME_ZONE = 'America/Los_Angeles'

export type RoutedEvent =
  | {
      readonly type: 'start'
      readonly provider: LlmModel['provider']
      readonly model: string
      /** Modelo que falhou antes do primeiro token (o primeiro da cadeia), quando houve fallback. */
      readonly fallbackFrom: string | null
      /** Instante (ms) em que a chamada a este modelo começou (antes do primeiro evento). */
      readonly attemptStartedAtMs: number
    }
  | LlmEvent

/** Uma tentativa que falhou antes do primeiro token (vira uma generation com erro no Langfuse). */
export interface FailedAttempt {
  readonly provider: LlmModel['provider']
  readonly model: string
  readonly error: LlmErrorKind
  /** A falha inteira: prazo do provedor e limite estourado (relatório das evals). */
  readonly cause: LlmError
  readonly startedAtMs: number
  readonly endedAtMs: number
}

interface RouteOptions {
  readonly zeroDataRetentionOnly: boolean
  /** Só este modelo da cadeia, sem fallback (evals por modelo); ausente = a cadeia inteira. */
  readonly onlyModel?: string
  /** Avisado de cada modelo que falhou antes do primeiro token, antes do fallback. */
  readonly onFailedAttempt?: (attempt: FailedAttempt) => void
}

export interface ProviderRouter {
  stream(request: LlmRequest, options: RouteOptions): AsyncIterable<RoutedEvent>
  /** Modelos que aceitariam uma chamada agora (breaker fechado), na ordem da cadeia. */
  available(options: RouteOptions): readonly string[]
  /** A cadeia tem algum modelo com ZDR (sem ele, EEE/UK/CH não são atendidos). */
  hasZeroRetentionModel(): boolean
}

interface Breaker {
  openUntilMs: number
  consecutiveFailures: number
}

const ERROR_STATUS = {
  [LlmErrorKind.RateLimited]: ProviderErrorStatus.RateLimited,
  [LlmErrorKind.Unavailable]: ProviderErrorStatus.Unavailable,
  [LlmErrorKind.Rejected]: ProviderErrorStatus.Rejected,
} as const satisfies Record<LlmErrorKind, ProviderErrorStatus>

export function createProviderRouter(deps: {
  readonly models: readonly LlmModel[]
  readonly clock: Clock
  /** Erros por provedor e fallbacks (padrão: nenhum). */
  readonly telemetry?: Telemetry
}): ProviderRouter {
  const telemetry = deps.telemetry ?? noopTelemetry
  const breakers = new Map<string, Breaker>(
    deps.models.map((model) => [model.model, { openUntilMs: 0, consecutiveFailures: 0 }]),
  )
  const now = (): number => deps.clock.now().getTime()
  const breakerOf = (model: LlmModel): Breaker => breakers.get(model.model) as Breaker

  function candidates(options: RouteOptions): LlmModel[] {
    const time = now()
    return deps.models.filter(
      (model) =>
        (!options.zeroDataRetentionOnly || model.zeroDataRetention) &&
        (options.onlyModel === undefined || model.model === options.onlyModel) &&
        breakerOf(model).openUntilMs <= time,
    )
  }

  function recordFailure(model: LlmModel, error: LlmError): void {
    telemetry.providerError(model.provider, ERROR_STATUS[error.kind])
    const breaker = breakerOf(model)
    const time = now()
    if (error.kind === LlmErrorKind.RateLimited) {
      breaker.openUntilMs = error.dailyQuota
        ? nextMidnightMs(time, QUOTA_RESET_TIME_ZONE)
        : time + (error.retryAfterMs ?? BREAKER_OPEN_MS)
      breaker.consecutiveFailures = 0
      return
    }
    breaker.consecutiveFailures += 1
    if (breaker.consecutiveFailures >= BREAKER_FAILURE_THRESHOLD) {
      breaker.openUntilMs = time + BREAKER_OPEN_MS
      breaker.consecutiveFailures = 0
    }
  }

  return {
    available: (options) => candidates(options).map((model) => model.model),
    hasZeroRetentionModel: () => deps.models.some((model) => model.zeroDataRetention),
    async *stream(request, options) {
      let fallbackFrom: string | null = null
      for (const model of candidates(options)) {
        const attemptStartedAtMs = now()
        const iterator = model.stream(request)[Symbol.asyncIterator]()
        let current: IteratorResult<LlmEvent>
        try {
          current = await iterator.next()
        } catch (error) {
          if (!(error instanceof LlmError)) {
            throw error
          }
          recordFailure(model, error)
          options.onFailedAttempt?.({
            provider: model.provider,
            model: model.model,
            error: error.kind,
            cause: error,
            startedAtMs: attemptStartedAtMs,
            endedAtMs: now(),
          })
          fallbackFrom ??= model.model
          continue
        }
        breakerOf(model).consecutiveFailures = 0
        if (fallbackFrom !== null) {
          telemetry.providerFallback(fallbackFrom, model.model)
        }
        yield {
          type: 'start',
          provider: model.provider,
          model: model.model,
          fallbackFrom,
          attemptStartedAtMs,
        }
        while (current.done !== true) {
          yield current.value
          try {
            current = await iterator.next()
          } catch (error) {
            if (error instanceof LlmError) {
              recordFailure(model, error)
              throw new ApplicationError({ code: ErrorCode.UpstreamUnavailable })
            }
            throw error
          }
        }
        return
      }
      throw new ApplicationError({ code: ErrorCode.UpstreamUnavailable })
    },
  }
}
