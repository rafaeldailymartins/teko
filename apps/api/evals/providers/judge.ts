import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

/**
 * O juiz das evals de geração (o Groq para o Gemini, o Gemini para o Groq) e o atacante e juiz do red
 * team gerado (o Groq). Os dois falam o mesmo protocolo, o `chat/completions` da OpenAI.
 *
 * Substitui os providers do promptfoo por dois motivos. O `groq:`, depois de um 429, espera o
 * `x-ratelimit-reset-requests`; no Groq esse header é o da cota diária: um limite por minuto, que
 * passa em segundos, parava a medição por horas. Aqui a espera é a do `retry-after`, as chamadas são
 * espaçadas, e uma espera longa (cota do dia esgotada) vira erro na hora. Erro do juiz reprova o gate.
 * E nenhum deles guarda o que o juiz escreveu: aqui cada julgamento vai para `reports/juiz.jsonl`,
 * porque uma nota sem o texto não dá para conferir.
 */
export const GROQ_JUDGE_MODEL = 'openai/gpt-oss-120b'

export const GEMINI_JUDGE_MODEL = 'gemini-3.5-flash-lite'

const JUDGES = {
  [GROQ_JUDGE_MODEL]: {
    url: 'https://api.groq.com/openai/v1/chat/completions',
    keyName: 'GROQ_API_KEY',
    // 8 mil tokens por minuto, com 2 a 3 mil por julgamento.
    intervalMs: 20_000,
  },
  [GEMINI_JUDGE_MODEL]: {
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    keyName: 'GEMINI_API_KEY',
    // 15 pedidos por minuto.
    intervalMs: 4500,
  },
} as const
export type JudgeModel = keyof typeof JUDGES
const MAX_ATTEMPTS = 5
const DEFAULT_RETRY_MS = 60_000
/** Acima disso a espera não é a do limite por minuto. */
const MAX_RETRY_MS = 120_000
const REQUEST_TIMEOUT_MS = 120_000

const replySchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })).min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number(), total_tokens: z.number() })
    .optional(),
})

const messagesSchema = z
  .array(z.object({ role: z.enum(['system', 'user', 'assistant']), content: z.string() }))
  .min(1)
type Messages = z.infer<typeof messagesSchema>

/** O promptfoo manda texto puro ou a lista de mensagens em JSON. */
export function toMessages(prompt: string): Messages {
  try {
    const parsed = messagesSchema.safeParse(JSON.parse(prompt))
    if (parsed.success) {
      return parsed.data
    }
  } catch {
    // Texto puro.
  }
  return [{ role: 'user', content: prompt }]
}

/** Espera pedida pela resposta 429, em ms. */
export function retryDelay(headers: Headers): number {
  const seconds = Number(headers.get('retry-after') ?? Number.NaN)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 + 1000 : DEFAULT_RETRY_MS
}

export interface JudgeDeps {
  readonly model: JudgeModel
  readonly apiKey: string | undefined
  /** Espaço entre chamadas; 0 desliga o ritmo (`EVAL_INTERVAL_MS`, só com LLM fake). */
  readonly intervalMs: number
  readonly fetch: typeof fetch
  readonly sleep: (ms: number) => Promise<unknown>
  readonly now: () => number
}

interface Judgement {
  readonly output: string
  readonly tokenUsage?: {
    readonly prompt: number
    readonly completion: number
    readonly total: number
  }
}

/** Cliente do juiz, com o ritmo e as repetições. Uma instância por processo do promptfoo. */
export function createJudge(
  deps: JudgeDeps,
): (prompt: string, temperature: number) => Promise<Judgement> {
  const { url, keyName } = JUDGES[deps.model]
  let nextAt = 0

  async function request(prompt: string, temperature: number): Promise<Response> {
    const wait = nextAt - deps.now()
    nextAt = Math.max(nextAt, deps.now()) + deps.intervalMs
    if (wait > 0) {
      await deps.sleep(wait)
    }
    return deps.fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${deps.apiKey ?? ''}`,
      },
      body: JSON.stringify({
        model: deps.model,
        messages: toMessages(prompt),
        temperature,
        reasoning_effort: 'low',
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  }

  return async (prompt, temperature) => {
    if (!deps.apiKey) {
      throw new Error(`juiz: falta ${keyName}`)
    }
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const response = await request(prompt, temperature)
      if (response.ok) {
        const { choices, usage } = replySchema.parse(await response.json())
        const output = choices[0]?.message.content ?? ''
        if (output === '') {
          throw new Error('juiz: resposta vazia')
        }
        return {
          output,
          ...(usage === undefined
            ? {}
            : {
                tokenUsage: {
                  prompt: usage.prompt_tokens,
                  completion: usage.completion_tokens,
                  total: usage.total_tokens,
                },
              }),
        }
      }
      if (response.status !== 429 && response.status < 500) {
        throw new Error(
          `juiz: ${deps.model} respondeu ${String(response.status)}: ${(await response.text()).slice(0, 300)}`,
        )
      }
      const delay = retryDelay(response.headers)
      if (delay > MAX_RETRY_MS) {
        throw new Error(
          `juiz: cota diária de ${deps.model} esgotada (espera de ${String(delay / 1000)} s)`,
        )
      }
      if (attempt < MAX_ATTEMPTS) {
        await deps.sleep(delay)
      }
    }
    throw new Error(`juiz: ${deps.model} não respondeu em ${String(MAX_ATTEMPTS)} tentativas`)
  }
}

/** O promptfoo cria um provider por asserção: o ritmo precisa ser um só por modelo no processo. */
const shared = new Map<JudgeModel, ReturnType<typeof createJudge>>()

function sharedJudge(model: JudgeModel): ReturnType<typeof createJudge> {
  const known = shared.get(model)
  if (known !== undefined) {
    return known
  }
  const { keyName, intervalMs } = JUDGES[model]
  const judge = createJudge({
    model,
    apiKey: process.env[keyName],
    intervalMs: Number(process.env['EVAL_INTERVAL_MS'] ?? intervalMs),
    fetch,
    sleep,
    now: Date.now,
  })
  shared.set(model, judge)
  return judge
}

const JUDGE_LOG = fileURLToPath(new URL('../../reports/juiz.jsonl', import.meta.url))

/** O que o promptfoo diz da chamada: a etapa do julgamento e as variáveis do caso. */
const callSchema = z.object({
  prompt: z.object({ label: z.string().optional() }).optional(),
  vars: z.object({ golden: z.object({ id: z.string() }).optional() }).optional(),
})

interface JudgeCall {
  readonly model: JudgeModel
  readonly prompt: string
  readonly context: unknown
}

/** Uma linha por chamada: caso, etapa, o que o juiz leu e o que respondeu. */
export function recordJudgement(
  call: JudgeCall,
  result: { readonly output: string } | { readonly error: string },
  file: string = JUDGE_LOG,
): void {
  const context = callSchema.safeParse(call.context)
  const line = {
    case: context.data?.vars?.golden?.id ?? null,
    step: context.data?.prompt?.label ?? null,
    model: call.model,
    prompt: call.prompt,
    ...('error' in result ? { error: result.error } : { output: result.output }),
  }
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, `${JSON.stringify(line)}\n`)
}

export default class JudgeProvider {
  readonly #model: JudgeModel
  readonly #temperature: number

  constructor(options?: {
    readonly config?: { readonly model?: JudgeModel; readonly temperature?: number }
  }) {
    this.#model = options?.config?.model ?? GROQ_JUDGE_MODEL
    this.#temperature = options?.config?.temperature ?? 0
  }

  id(): string {
    return `teko-juiz:${this.#model}`
  }

  async callApi(prompt: string, context?: unknown) {
    const call: JudgeCall = { model: this.#model, prompt, context }
    try {
      const judgement = await sharedJudge(this.#model)(prompt, this.#temperature)
      recordJudgement(call, judgement)
      return judgement
    } catch (error) {
      const failure = { error: error instanceof Error ? error.message : String(error) }
      recordJudgement(call, failure)
      return failure
    }
  }
}
