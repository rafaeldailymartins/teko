import type { TekoStreamChunk } from '@teko/shared/contracts'
import type { Locale } from '@teko/shared/i18n'
import { redact } from '@teko/shared/pii'
import type { ReferenceSource } from '@teko/shared/vigencia'
import type { Evidence } from '#domain/qa/evidence.ts'
import type { StoredReferenceInput } from '../ports/question-repository.ts'
import {
  type AnswerOutcome,
  type AnswerPipelineDeps,
  runAnswerPipeline,
} from './answer-pipeline.ts'
import { RetrievalOutcome, type RetrieveEvidence } from './retrieve-evidence.ts'

/**
 * Resposta completa sem sessão, cota nem persistência, para as evals de geração e o red team da
 * stack de CI (`POST /api/v1/_eval/answer`, só com `APP_ENV=ci`). Usa o mesmo pipeline do stream,
 * com a pergunta redigida e o mesmo teto de tempo.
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

export function createEvalAnswer(
  deps: AnswerPipelineDeps & { readonly timeoutMs: number },
): EvalAnswer {
  return async (command) => {
    const chunks: TekoStreamChunk[] = []
    let outcome: AnswerOutcome | null = null
    let evidence: readonly Evidence[] = []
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
    for await (const chunk of runAnswerPipeline(
      { ...deps, retrieveEvidence },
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
    )) {
      chunks.push(chunk)
    }
    return { chunks, outcome, evidence }
  }
}
