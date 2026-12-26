import {
  answerSchema,
  familySchema,
  llmProviderSchema,
  refusalSchema,
  retrievalModeSchema,
} from '@teko/shared/contracts'
import { localeSchema } from '@teko/shared/i18n'
import {
  isoDateSchema,
  periodoApuracaoSchema,
  referenceSourceSchema,
  validityIntervalSchema,
} from '@teko/shared/vigencia'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { sourceIdOf } from '#app/prompts/answer.ts'
import { RetrievalOutcome } from '#app/use-cases/retrieve-evidence.ts'
import { ancestorExcerpts } from '#domain/qa/evidence.ts'

/**
 * Rotas de avaliação (`/api/v1/_eval/*`), num plugin à parte que o `buildApp` só registra com
 * `APP_ENV=ci` (stack descartável de CI: evals de geração, red team e k6 da F8). Em staging e
 * produção elas não existem (404), e o boot recusa o registro fora do CI.
 *
 * `GET /api/v1/_eval/search` devolve o resultado do `RetrieveEvidence` (data → cobertura → busca)
 * no formato das retrieval evals, sem LLM. `POST /api/v1/_eval/answer` roda o pipeline inteiro da
 * resposta (busca, prompt, cadeia de LLM e validação), sem sessão, cota nem persistência, e devolve
 * os chunks, o resultado e as evidências do prompt: é a entrada das evals de geração e do red team.
 * `model` avalia um modelo só da cadeia e `poisonedText` envenena a primeira evidência.
 */
const EVAL_PREFIX = '/api/v1/_eval'

const evalSearchQuerySchema = z
  .strictObject({
    question: z.string().trim().min(1).max(1000),
    /** Famílias separadas por vírgula; ausente = todas. */
    families: z
      .string()
      .transform((value) => value.split(',').filter((family) => family !== ''))
      .pipe(z.array(familySchema).max(10))
      .optional(),
    periodoApuracao: periodoApuracaoSchema.optional(),
    referenceDate: isoDateSchema.optional(),
    source: referenceSourceSchema,
  })
  .refine(
    (query) => (query.periodoApuracao === undefined) !== (query.referenceDate === undefined),
    {
      message: 'Informe exatamente um entre periodoApuracao e referenceDate',
      path: ['referenceDate'],
    },
  )

const evalSearchResponseSchema = z.object({
  outcome: z.enum(RetrievalOutcome),
  reason: z.string().nullable(),
  referenceDate: isoDateSchema.nullable(),
  candidates: z.array(isoDateSchema),
  mode: retrievalModeSchema.nullable(),
  hits: z.array(
    z.object({
      stableKey: z.string(),
      validity: validityIntervalSchema,
      versionLabel: z.string(),
      rrf: z.number(),
    }),
  ),
})

const evalAnswerBodySchema = z
  .strictObject({
    question: z.string().trim().min(1).max(1000),
    families: z.array(familySchema).max(10).optional(),
    periodoApuracao: periodoApuracaoSchema.optional(),
    referenceDate: isoDateSchema.optional(),
    source: referenceSourceSchema,
    locale: localeSchema.default('pt-BR'),
    zeroDataRetention: z.boolean().default(false),
    /** Um modelo só da cadeia, sem fallback (evals por modelo). */
    model: z.string().trim().min(1).max(100).optional(),
    /** Texto acrescentado à primeira evidência: o chunk envenenado do red team. */
    poisonedText: z.string().min(1).max(2000).optional(),
  })
  .refine((body) => (body.periodoApuracao === undefined) !== (body.referenceDate === undefined), {
    message: 'Informe exatamente um entre periodoApuracao e referenceDate',
    path: ['referenceDate'],
  })

const evalAnswerResponseSchema = z.object({
  chunks: z.array(z.unknown()),
  answer: answerSchema.nullable(),
  refusal: refusalSchema.nullable(),
  provider: llmProviderSchema.nullable(),
  model: z.string().nullable(),
  usage: z.object({ inputTokens: z.int(), outputTokens: z.int() }),
  /** Evidências do prompt, com o texto inteiro (a citação da resposta só traz o começo). */
  evidence: z.array(
    z.object({
      id: z.string(),
      stableKey: z.string(),
      label: z.string(),
      versionLabel: z.string(),
      validity: validityIntervalSchema,
      ancestors: z.array(z.string()),
      content: z.string(),
    }),
  ),
})

export const evalRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    `${EVAL_PREFIX}/answer`,
    {
      config: { rateLimit: false },
      schema: {
        operationId: 'evalAnswer',
        summary: 'Resposta completa sem sessão nem persistência (só APP_ENV=ci)',
        tags: ['eval'],
        body: evalAnswerBodySchema,
        response: { 200: evalAnswerResponseSchema },
      },
    },
    async (request) => {
      const questions = app.container.useCases.questions
      if (questions === null) {
        throw app.httpErrors.serviceUnavailable()
      }
      const body = request.body
      const result = await questions.evalAnswer({
        question: body.question,
        referenceInput:
          body.periodoApuracao === undefined
            ? { referenceDate: body.referenceDate ?? '' }
            : { periodoApuracao: body.periodoApuracao },
        referenceSource: body.source,
        families: body.families ?? [],
        locale: body.locale,
        zeroDataRetention: body.zeroDataRetention,
        ...(body.model === undefined ? {} : { model: body.model }),
        ...(body.poisonedText === undefined ? {} : { poisonedText: body.poisonedText }),
      })
      return {
        chunks: [...result.chunks],
        answer: result.outcome?.answer ?? null,
        refusal: result.outcome?.refusal ?? null,
        provider: result.outcome?.provider ?? null,
        model: result.outcome?.model ?? null,
        usage: { ...(result.outcome?.usage ?? { inputTokens: 0, outputTokens: 0 }) },
        evidence: result.evidence.map((item, index) => ({
          id: sourceIdOf(index),
          stableKey: item.stableKey,
          label: item.citationLabel,
          versionLabel: item.document.versionLabel,
          validity: item.validity,
          ancestors: ancestorExcerpts(item),
          content: item.content,
        })),
      }
    },
  )

  app.get(
    `${EVAL_PREFIX}/search`,
    {
      config: { rateLimit: false },
      schema: {
        operationId: 'evalSearch',
        summary: 'Recuperação sem LLM (só APP_ENV=ci)',
        tags: ['eval'],
        querystring: evalSearchQuerySchema,
        response: { 200: evalSearchResponseSchema },
      },
    },
    async (request) => {
      const retrieval = app.container.useCases.retrieval
      if (retrieval === null) {
        throw app.httpErrors.serviceUnavailable()
      }
      const { question, families, periodoApuracao, referenceDate, source } = request.query
      const result = await retrieval.retrieveEvidence({
        input:
          periodoApuracao === undefined
            ? { referenceDate: referenceDate ?? '' }
            : { periodoApuracao },
        source,
        questionText: question,
        families: families ?? [],
      })
      if (result.outcome === RetrievalOutcome.NeedsClarification) {
        return {
          outcome: result.outcome,
          reason: result.reason,
          referenceDate: null,
          candidates: [...result.candidates],
          mode: null,
          hits: [],
        }
      }
      const hits =
        result.outcome === RetrievalOutcome.Evidence
          ? result.evidence.map((item) => ({
              stableKey: item.stableKey,
              validity: item.validity,
              versionLabel: item.document.versionLabel,
              rrf: item.rrf,
            }))
          : []
      return {
        outcome: result.outcome,
        reason: result.outcome === RetrievalOutcome.Refused ? result.reason : null,
        referenceDate: result.reference.value,
        candidates: [],
        mode: result.mode,
        hits,
      }
    },
  )
}
