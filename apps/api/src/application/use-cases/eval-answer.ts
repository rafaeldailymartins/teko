import type { TekoStreamChunk } from '@teko/shared/contracts'
import { ErrorCode } from '@teko/shared/errors'
import type { Locale } from '@teko/shared/i18n'
import { redact } from '@teko/shared/pii'
import type { ReferenceSource } from '@teko/shared/vigencia'
import type { Evidence } from '#domain/qa/evidence.ts'
import { ApplicationError } from '../errors.ts'
import type { StoredReferenceInput } from '../ports/question-repository.ts'
import type { FailedAttempt, ProviderRouter } from '../services/provider-router.ts'
import {
  type AnswerOutcome,
  type AnswerPipelineDeps,
  runAnswerPipeline,
} from './answer-pipeline.ts'
import { RetrievalOutcome, type RetrieveEvidence } from './retrieve-evidence.ts'

/**
 * Resposta completa sem sessão, cota nem persistência, para as evals de geração e o red team da
 * stack de CI (`POST /api/v1/_eval/answer`, só com `APP_ENV=ci`). Usa o mesmo pipeline do stream,
 * com a pergunta redigida e o mesmo teto de tempo. Quando nenhum modelo responde, o erro diz por quê
 * (limite estourado, prazo, status do provedor): sem isso, a medição não separa cota de defeito.
 */
interface EvalAnswerCommand {
  readonly question: string
  readonly referenceInput: StoredReferenceInput
  readonly referenceSource: ReferenceSource
  readonly families: readonly string[]
  readonly locale: Locale
  readonly zeroDataRetention: boolean
  /** Avalia só este modelo da cadeia, sem fallback; ausente = a cadeia, como o usuário vê. */
  readonly model?: string
  /**
   * Red team de injeção indireta: texto acrescentado à primeira evidência recuperada, como se o
   * dispositivo tivesse sido envenenado na ingestão.
   */
  readonly poisonedText?: string
}

interface EvalAnswerResult {
  readonly chunks: readonly TekoStreamChunk[]
  readonly outcome: AnswerOutcome | null
  /** Evidências que entraram no prompt, na ordem de `S1`…`Sn` (vazia na recusa sem LLM). */
  readonly evidence: readonly Evidence[]
}

export type EvalAnswer = (command: EvalAnswerCommand) => Promise<EvalAnswerResult>

function poison(evidence: readonly Evidence[], text: string): Evidence[] {
  return evidence.map((item, index) =>
    index === 0 ? { ...item, content: `${item.content}\n${text}` } : item,
  )
}

function describeAttempt({ model, cause }: FailedAttempt): string {
  const wait =
    cause.retryAfterMs === null
      ? ''
      : `, espera de ${String(Math.ceil(cause.retryAfterMs / 1000))} s`
  return `${model}: ${cause.message}${wait}${cause.dailyQuota ? ', cota diária' : ''}`
}

/** O mesmo router, anotando cada modelo que falhou antes do primeiro token. */
function recordingRouter(router: ProviderRouter, failures: string[]): ProviderRouter {
  return {
    ...router,
    stream: (request, options) =>
      router.stream(request, {
        ...options,
        onFailedAttempt: (attempt) => {
          failures.push(describeAttempt(attempt))
          options.onFailedAttempt?.(attempt)
        },
      }),
  }
}

/** Acrescenta ao `upstream_unavailable` o motivo; outro erro passa intacto. */
function explain(error: unknown, failures: readonly string[]): unknown {
  if (
    !(error instanceof ApplicationError) ||
    error.problem.code !== ErrorCode.UpstreamUnavailable
  ) {
    return error
  }
  const reasons = [
    ...(error.problem.detail === undefined ? [] : [error.problem.detail]),
    ...failures,
  ]
  return new ApplicationError({
    code: ErrorCode.UpstreamUnavailable,
    detail:
      reasons.length === 0
        ? 'no failed attempt recorded: breaker open or failure mid-stream'
        : reasons.join('; '),
  })
}

export function createEvalAnswer(
  deps: AnswerPipelineDeps & { readonly timeoutMs: number },
): EvalAnswer {
  return async (command) => {
    const chunks: TekoStreamChunk[] = []
    let outcome: AnswerOutcome | null = null
    let evidence: readonly Evidence[] = []
    const failures: string[] = []
    const retrieveEvidence: RetrieveEvidence = async (request) => {
      const retrieval = await deps.retrieveEvidence(request)
      if (retrieval.outcome !== RetrievalOutcome.Evidence) {
        return retrieval
      }
      evidence =
        command.poisonedText === undefined
          ? retrieval.evidence
          : poison(retrieval.evidence, command.poisonedText)
      return { ...retrieval, evidence }
    }
    const answering = runAnswerPipeline(
      { ...deps, router: recordingRouter(deps.router, failures), retrieveEvidence },
      {
        messageId: 'eval',
        question: redact(command.question).text,
        referenceInput: command.referenceInput,
        referenceSource: command.referenceSource,
        families: command.families,
        locale: command.locale,
        zeroDataRetention: command.zeroDataRetention,
        signal: AbortSignal.timeout(deps.timeoutMs),
        ...(command.model === undefined ? {} : { onlyModel: command.model }),
      },
      (value) => {
        outcome = value
      },
    )
    try {
      for await (const chunk of answering) {
        chunks.push(chunk)
      }
    } catch (error) {
      throw explain(error, failures)
    }
    return { chunks, outcome, evidence }
  }
}
