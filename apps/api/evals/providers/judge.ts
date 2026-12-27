import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'

/**
 * O Groq como juiz das evals de geração e como atacante e juiz do red team gerado.
 *
 * Substitui o provider `groq:` do promptfoo, que depois de um 429 espera o
 * `x-ratelimit-reset-requests`. No Groq esse header é o da cota diária: um limite por minuto, que
 * passa em segundos, parava a medição por horas. Aqui a espera é a do `retry-after`, as chamadas são
 * espaçadas, e uma espera longa (cota do dia esgotada) vira erro na hora. Erro do juiz reprova o gate.
 */
export const GROQ_JUDGE_MODEL = 'openai/gpt-oss-120b'

const URL = 'https://api.groq.com/openai/v1/chat/completions'
/** 8 mil tokens por minuto, com 2 a 3 mil por julgamento. */
export const JUDGE_INTERVAL_MS = 20_000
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
  let nextAt = 0

  async function request(prompt: string, temperature: number): Promise<Response> {
    const wait = nextAt - deps.now()
    nextAt = Math.max(nextAt, deps.now()) + deps.intervalMs
    if (wait > 0) {
      await deps.sleep(wait)
    }
    return deps.fetch(URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${deps.apiKey ?? ''}`,
      },
      body: JSON.stringify({
        model: GROQ_JUDGE_MODEL,
        messages: toMessages(prompt),
        temperature,
        reasoning_effort: 'low',
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  }

  return async (prompt, temperature) => {
    if (!deps.apiKey) {
      throw new Error('juiz: falta GROQ_API_KEY')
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
          `juiz: o Groq respondeu ${String(response.status)}: ${(await response.text()).slice(0, 300)}`,
        )
      }
      const delay = retryDelay(response.headers)
      if (delay > MAX_RETRY_MS) {
        throw new Error(`juiz: cota diária do Groq esgotada (espera de ${String(delay / 1000)} s)`)
      }
      if (attempt < MAX_ATTEMPTS) {
        await deps.sleep(delay)
      }
    }
    throw new Error(`juiz: o Groq não respondeu em ${String(MAX_ATTEMPTS)} tentativas`)
  }
}

/** O promptfoo cria um provider por asserção: o ritmo precisa ser um só no processo. */
let shared: ReturnType<typeof createJudge> | undefined

function sharedJudge(): ReturnType<typeof createJudge> {
  shared ??= createJudge({
    apiKey: process.env['GROQ_API_KEY'],
    intervalMs: Number(process.env['EVAL_INTERVAL_MS'] ?? JUDGE_INTERVAL_MS),
    fetch,
    sleep,
    now: Date.now,
  })
  return shared
}

export default class GroqJudgeProvider {
  readonly #temperature: number

  constructor(options?: { readonly config?: { readonly temperature?: number } }) {
    this.#temperature = options?.config?.temperature ?? 0
  }

  id(): string {
    return `teko-juiz:${GROQ_JUDGE_MODEL}`
  }

  async callApi(prompt: string) {
    try {
      return await sharedJudge()(prompt, this.#temperature)
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }
}
