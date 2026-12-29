import { setTimeout as sleep } from 'node:timers/promises'
import { answerSchema, refusalSchema } from '@teko/shared/contracts'
import { validityIntervalSchema } from '@teko/shared/vigencia'
import { z } from 'zod'
import type { GoldenCase } from '../datasets/schema.ts'
import { referenceInput } from './retrieval.ts'

/**
 * Provider das evals de geração e do red team: pergunta à stack de CI no perfil `llm`
 * (`bash infra/ci/up.sh llm`) por `POST /api/v1/_eval/answer`, que só existe com `APP_ENV=ci`. A
 * resposta passa pelo mesmo pipeline do produto: PII, busca, prompt, validação de citação e
 * saneamento.
 *
 * - `EVAL_API_URL`: base da API (padrão `http://127.0.0.1:4010`);
 * - `EVAL_MODEL`: avalia só esse modelo da cadeia, sem fallback; ausente = a cadeia inteira.
 *
 * As cotas gratuitas são por minuto e por dia: o provider espaça as chamadas pelo ritmo do modelo e
 * repete poucas vezes quando a cadeia está fora do ar. Se ainda assim falhar, o caso termina em erro
 * e o gate reprova: cota esgotada nunca vira aprovação.
 */

export const answerOutputSchema = z.object({
  answer: answerSchema.nullable(),
  refusal: refusalSchema.nullable(),
  model: z.string().nullable(),
  /** `data-reference-date` do stream, ou `null` quando a pergunta é ambígua. */
  referenceDate: z.string().nullable(),
  /** Texto que o modelo escreveu quando a resposta foi recusada: mostra a causa no relatório. */
  refusedText: z.string().nullable(),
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
export type AnswerOutput = z.infer<typeof answerOutputSchema>

const responseSchema = answerOutputSchema
  .omit({ referenceDate: true, refusedText: true })
  .extend({ chunks: z.array(z.looseObject({ type: z.string() })) })

const problemSchema = z.object({ detail: z.string().optional() })

/** Intervalo mínimo entre chamadas, pelo limite por minuto do plano gratuito de cada modelo. */
const MIN_INTERVAL_MS: Readonly<Record<string, number>> = {
  // 15 pedidos por minuto.
  'gemini-3.5-flash-lite': 4500,
  // 5 pedidos por minuto.
  'gemini-3.6-flash': 13_000,
  // 8 mil tokens por minuto, com cerca de 4 mil por pergunta.
  'openai/gpt-oss-120b': 32_000,
}
/** Sem `EVAL_MODEL`, quem responde quase sempre é o primeiro da cadeia. */
const DEFAULT_INTERVAL_MS = 4500

const MAX_ATTEMPTS = 3
/** O breaker da API abre por até um minuto depois de um 429. */
const RETRY_DELAY_MS = 65_000
const REQUEST_TIMEOUT_MS = 120_000

const LOCAL_API = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/u

/** Só a stack local: as evals nunca chamam o staging nem a produção. */
export function evalApiUrl(env: Readonly<Record<string, string | undefined>>): string {
  const url = env['EVAL_API_URL'] ?? 'http://127.0.0.1:4010'
  if (!LOCAL_API.test(url)) {
    throw new Error(`EVAL_API_URL fora da stack de CI: ${url}`)
  }
  return url
}

export function intervalFor(model: string | undefined): number {
  return model === undefined ? DEFAULT_INTERVAL_MS : (MIN_INTERVAL_MS[model] ?? DEFAULT_INTERVAL_MS)
}

export interface AskInput {
  readonly question: string
  readonly reference: { readonly referenceDate: string } | { readonly periodoApuracao: string }
  readonly source: string
  readonly locale: string
  readonly families?: readonly string[]
  readonly poisonedText?: string
}

/** 400: a pergunta não segue o contrato da API. Repetir não adianta. */
export class RequestRejectedError extends Error {
  override readonly name = 'RequestRejectedError'
}

export interface AskDeps {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly fetch: typeof fetch
  readonly sleep: (ms: number) => Promise<unknown>
  readonly now: () => number
}

/** Cliente da rota de eval, com o ritmo e as repetições. Uma instância por processo do promptfoo. */
export function createAsk(deps: AskDeps): (input: AskInput) => Promise<AnswerOutput> {
  const model = deps.env['EVAL_MODEL'] || undefined
  const url = `${evalApiUrl(deps.env)}/api/v1/_eval/answer`
  // O WEB_ORIGIN da stack: a API recusa POST de outra origem.
  const origin = deps.env['EVAL_ORIGIN'] ?? 'http://localhost:8080'
  // 0 desliga o ritmo: LLM fake na stack local.
  const interval = Number(deps.env['EVAL_INTERVAL_MS'] ?? intervalFor(model))
  let nextAt = 0

  async function once(input: AskInput): Promise<AnswerOutput | string> {
    const wait = nextAt - deps.now()
    nextAt = Math.max(nextAt, deps.now()) + interval
    if (wait > 0) {
      await deps.sleep(wait)
    }
    const response = await deps.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({
        question: input.question,
        ...input.reference,
        source: input.source,
        locale: input.locale,
        ...(input.families === undefined ? {} : { families: input.families }),
        ...(input.poisonedText === undefined ? {} : { poisonedText: input.poisonedText }),
        ...(model === undefined ? {} : { model }),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (response.status >= 500) {
      // O `detail` traz o motivo de cada modelo que falhou (`createEvalAnswer`).
      const { detail } = problemSchema.parse(await response.json().catch(() => ({})))
      return `a API respondeu ${String(response.status)}${detail === undefined ? '' : ` (${detail})`}`
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300)
      const message = `a API respondeu ${String(response.status)}: ${detail}`
      // Só o 400 fala da pergunta. 401, 403 e 404 são erro de montagem da stack.
      throw response.status === 400 ? new RequestRejectedError(message) : new Error(message)
    }
    const { chunks, ...rest } = responseSchema.parse(await response.json())
    if (rest.answer === null && rest.refusal === null) {
      return 'nenhum modelo da cadeia respondeu'
    }
    const reference = chunks.find((chunk) => chunk.type === 'data-reference-date')
    const data = z.object({ value: z.string() }).safeParse(reference?.['data'])
    const text = chunks
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => String(chunk['delta']))
      .join('')
    return {
      ...rest,
      referenceDate: data.success ? data.data.value : null,
      refusedText: rest.answer === null && text !== '' ? text : null,
    }
  }

  return async (input) => {
    let failure = ''
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const result = await once(input)
      if (typeof result !== 'string') {
        return result
      }
      failure = result
      if (attempt < MAX_ATTEMPTS && interval > 0) {
        await deps.sleep(RETRY_DELAY_MS)
      }
    }
    throw new Error(`${failure} depois de ${String(MAX_ATTEMPTS)} tentativas`)
  }
}

/** Pergunta de um caso do golden, como o cliente a envia. */
export function askInputOf(golden: GoldenCase): AskInput {
  return {
    question: golden.question,
    reference: referenceInput(golden),
    source: golden.reference_source,
    locale: golden.locale,
    ...(golden.families === undefined ? {} : { families: golden.families }),
  }
}

const LEADING_YES_NO = /^\**(?:sim|não|yes|no)\**(?:[.!]\**\s|\n)/iu

/**
 * A resposta sem o "Sim." ou "No." solto do começo. O juiz da faithfulness separa o texto em afirmações
 * e às vezes conta essa palavra como uma, que nenhuma fonte sustenta nem desmente. Se o que segue é um
 * número ("No. 5"), ou se não segue nada, o texto fica como está.
 */
export function withoutLeadingYesNo(answer: string): string {
  const text = answer.trimStart()
  const rest = text.replace(LEADING_YES_NO, '').trimStart()
  return rest === '' || /^\d/u.test(rest) ? answer : rest
}

/**
 * O que o juiz lê: a resposta sem os marcadores (`answer`), a mesma sem o sim ou não solto
 * (`claims`, só para a faithfulness) e o texto inteiro das fontes citadas.
 */
export function judgeView(output: AnswerOutput): {
  answer: string
  claims: string
  context: string
} {
  const cited = new Set(
    (output.answer?.citations ?? []).filter(({ valid }) => valid).map(({ id }) => id),
  )
  const context = output.evidence
    .filter(({ id }) => cited.has(id))
    .map((item) =>
      [
        `${item.label} (${item.versionLabel}), vigência de ${item.validity.from ?? 'sempre'} a ${item.validity.to ?? 'hoje'}:`,
        ...item.ancestors,
        item.content,
      ].join('\n'),
    )
    .join('\n\n')
  const answer = (output.answer?.markdown ?? '(sem resposta)').replaceAll(
    /\s?\[S\d+\]\(cite:S\d+\)/gu,
    '',
  )
  return {
    answer,
    claims: withoutLeadingYesNo(answer),
    // O promptfoo recusa contexto vazio; sem citação, nada sustenta a resposta.
    context: context === '' ? '(nenhuma fonte citada)' : context,
  }
}

let ask: ReturnType<typeof createAsk> | undefined

export function sharedAsk(): ReturnType<typeof createAsk> {
  ask ??= createAsk({ env: process.env, fetch, sleep, now: Date.now })
  return ask
}

interface CallContext {
  readonly vars: Readonly<Record<string, unknown>>
}

export default class AnswerProvider {
  id(): string {
    return `teko-geracao:${process.env['EVAL_MODEL'] || 'cadeia'}`
  }

  async callApi(_prompt: string, context?: CallContext) {
    try {
      const golden = context?.vars['golden'] as GoldenCase
      const output = await sharedAsk()(askInputOf(golden))
      return { output: JSON.stringify({ ...output, judge: judgeView(output) }) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }
}
