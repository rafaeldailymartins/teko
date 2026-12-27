import { describe, expect, it } from 'vitest'
import { LlmError, type LlmEvent, type LlmModel } from '#app/ports/llm-port.ts'
import {
  createLlmChain,
  GEMINI_BASE_URL,
  GROQ_BASE_URL,
  pinnedFetch,
  quotaHint,
  retryAfterMs,
  toLlmError,
} from './ai-sdk-llm.ts'

/** Chaves de teste montadas em runtime: nenhum literal com cara de chave (gitleaks). */
const GEMINI_KEY = 'g'.repeat(16)
const GROQ_KEY = 'q'.repeat(16)

const REQUEST = {
  system: 'sistema',
  prompt: 'pergunta',
  temperature: 0.1,
  maxOutputTokens: 100,
  signal: new AbortController().signal,
}

function sse(events: readonly unknown[], done = false): Response {
  const body = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}${done ? 'data: [DONE]\n\n' : ''}`
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

const GEMINI_STREAM = [
  { candidates: [{ content: { role: 'model', parts: [{ text: 'Vale ' }] }, index: 0 }] },
  {
    candidates: [
      { content: { role: 'model', parts: [{ text: '[S1].' }] }, finishReason: 'STOP', index: 0 },
    ],
    usageMetadata: { promptTokenCount: 42, candidatesTokenCount: 4, totalTokenCount: 46 },
  },
]

const GROQ_STREAM = [
  {
    id: 'c1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'openai/gpt-oss-120b',
    choices: [{ index: 0, delta: { role: 'assistant', content: 'Olá' }, finish_reason: null }],
  },
  {
    id: 'c1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'openai/gpt-oss-120b',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    x_groq: { usage: { prompt_tokens: 30, completion_tokens: 2, total_tokens: 32 } },
  },
]

/** Corpos de 429 no formato do Gemini (`google.rpc.Status` com `QuotaFailure` e `RetryInfo`). */
const RPC = 'type.googleapis.com/google.rpc.'

function gemini429(quotaId: string, retryDelay: string): unknown {
  return {
    error: {
      code: 429,
      message: 'You exceeded your current quota.',
      status: 'RESOURCE_EXHAUSTED',
      details: [
        {
          '@type': `${RPC}QuotaFailure`,
          violations: [
            {
              quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
              quotaId,
            },
          ],
        },
        { '@type': `${RPC}Help`, links: [] },
        { '@type': `${RPC}RetryInfo`, retryDelay },
      ],
    },
  }
}

const PER_MINUTE_429 = gemini429('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '37.5s')
const DAILY_429 = gemini429('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '20s')

interface Call {
  readonly url: string
  readonly headers: Headers
  readonly body: unknown
}

function chainWith(respond: (url: string) => Response): { chain: LlmModel[]; calls: Call[] } {
  const calls: Call[] = []
  const chain = createLlmChain({
    geminiApiKey: GEMINI_KEY,
    groqApiKey: GROQ_KEY,
    geminiModels: ['gemini-a', 'gemini-b'],
    groqModel: 'openai/gpt-oss-120b',
    fetch: async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push({
        url,
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
      })
      return respond(url)
    },
  })
  return { chain, calls }
}

async function collect(model: LlmModel): Promise<LlmEvent[]> {
  const events: LlmEvent[] = []
  for await (const event of model.stream(REQUEST)) {
    events.push(event)
  }
  return events
}

describe('createLlmChain', () => {
  it('monta Gemini, Gemini e Groq, só o Groq com ZDR', () => {
    const { chain } = chainWith(() => new Response(null, { status: 500 }))
    expect(chain.map((model) => [model.provider, model.model, model.zeroDataRetention])).toEqual([
      ['gemini', 'gemini-a', false],
      ['gemini', 'gemini-b', false],
      ['groq', 'openai/gpt-oss-120b', true],
    ])
  })

  it('Gemini: stream no host fixo, com a chave no header e sem retry', async () => {
    const { chain, calls } = chainWith(() => sse(GEMINI_STREAM))
    const events = await collect(chain[0] as LlmModel)
    expect(events).toEqual([
      { type: 'text', text: 'Vale ' },
      { type: 'text', text: '[S1].' },
      { type: 'finish', usage: { inputTokens: 42, outputTokens: 4 } },
    ])
    expect(calls).toHaveLength(1)
    expect(
      calls[0]?.url.startsWith(`${GEMINI_BASE_URL}/models/gemini-a:streamGenerateContent`),
    ).toBe(true)
    expect(calls[0]?.headers.get('x-goog-api-key')).toBe(GEMINI_KEY)
  })

  it('Groq: stream compatível com OpenAI no host fixo', async () => {
    const { chain, calls } = chainWith(() => sse(GROQ_STREAM, true))
    const events = await collect(chain[2] as LlmModel)
    expect(events[0]).toEqual({ type: 'text', text: 'Olá' })
    expect(events.at(-1)?.type).toBe('finish')
    expect(calls[0]?.url).toBe(`${GROQ_BASE_URL}/chat/completions`)
    expect(calls[0]?.headers.get('authorization')).toBe(`Bearer ${GROQ_KEY}`)
  })

  it('Gemini e Groq: a saída que bateu no teto de tokens sai marcada como cortada', async () => {
    const { chain } = chainWith((url) =>
      url.startsWith(GROQ_BASE_URL)
        ? sse(
            [
              GROQ_STREAM[0],
              { ...GROQ_STREAM[1], choices: [{ index: 0, delta: {}, finish_reason: 'length' }] },
            ],
            true,
          )
        : sse([
            {
              candidates: [
                {
                  content: { role: 'model', parts: [{ text: '* **0' }] },
                  finishReason: 'MAX_TOKENS',
                  index: 0,
                },
              ],
            },
          ]),
    )
    for (const model of [chain[0], chain[2]] as LlmModel[]) {
      expect((await collect(model)).at(-1)).toMatchObject({ type: 'finish', truncated: true })
    }
  })

  it('Gemini e Groq: o raciocínio devolvido sai no finish, depois do texto', async () => {
    const thought = { content: { role: 'model', parts: [{ text: 'Penso.', thought: true }] } }
    const { chain } = chainWith((url) =>
      url.startsWith(GROQ_BASE_URL)
        ? sse(
            [
              {
                ...GROQ_STREAM[0],
                choices: [{ index: 0, delta: { role: 'assistant', reasoning: 'Pen' } }],
              },
              { ...GROQ_STREAM[0], choices: [{ index: 0, delta: { reasoning: 'so.' } }] },
              ...GROQ_STREAM,
            ],
            true,
          )
        : sse([{ candidates: [{ ...thought, index: 0 }] }, ...GEMINI_STREAM]),
    )
    const gemini = await collect(chain[0] as LlmModel)
    expect(gemini[0]).toEqual({ type: 'text', text: 'Vale ' })
    expect(gemini.at(-1)).toEqual({
      type: 'finish',
      usage: { inputTokens: 42, outputTokens: 4 },
      reasoning: 'Penso.',
    })
    const groq = await collect(chain[2] as LlmModel)
    expect(groq[0]).toEqual({ type: 'text', text: 'Olá' })
    expect(groq.at(-1)).toMatchObject({ type: 'finish', reasoning: 'Penso.' })
  })

  it('raciocínio: o Gemini sempre pede o resumo; nível mínimo no Gemini e no Groq só se pedido', async () => {
    const { chain, calls } = chainWith((url) =>
      url.startsWith(GROQ_BASE_URL) ? sse(GROQ_STREAM, true) : sse(GEMINI_STREAM),
    )
    for (const model of [chain[0], chain[2]] as LlmModel[]) {
      for await (const _event of model.stream({ ...REQUEST, reasoning: 'minimal' })) {
        // só a requisição importa
      }
    }
    await collect(chain[0] as LlmModel)
    const [gemini, groq, plain] = calls.map((call) => call.body as Record<string, unknown>)
    expect(gemini?.['generationConfig']).toMatchObject({
      thinkingConfig: { thinkingLevel: 'minimal', includeThoughts: true },
    })
    expect(groq?.['reasoning_effort']).toBe('low')
    expect(plain?.['generationConfig']).toMatchObject({
      thinkingConfig: { includeThoughts: true },
    })
    expect(plain?.['generationConfig']).not.toHaveProperty('thinkingConfig.thinkingLevel')
  })

  it.each([
    [429, { 'retry-after': '30' }, 'rate_limited', 30_000],
    [503, {}, 'unavailable', null],
    [401, {}, 'rejected', null],
  ] as const)('HTTP %i → LlmError %s', async (status, headers, kind, retryAfter) => {
    const { chain } = chainWith(
      () =>
        new Response(JSON.stringify({ error: { code: status, message: 'x', status: 'X' } }), {
          status,
          headers: { 'content-type': 'application/json', ...headers },
        }),
    )
    const failure = await collect(chain[0] as LlmModel).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(LlmError)
    expect(failure).toMatchObject({ kind, retryAfterMs: retryAfter, dailyQuota: false })
  })

  it.each([
    ['por minuto', PER_MINUTE_429, 37_500, false],
    ['diária', DAILY_429, 20_000, true],
  ] as const)(
    '429 do Gemini %s: prazo e cota lidos do corpo',
    async (_name, body, retry, daily) => {
      const { chain } = chainWith(
        () =>
          new Response(JSON.stringify(body), {
            status: 429,
            headers: { 'content-type': 'application/json' },
          }),
      )
      const failure = await collect(chain[0] as LlmModel).catch((error: unknown) => error)
      expect(failure).toMatchObject({
        kind: 'rate_limited',
        retryAfterMs: retry,
        dailyQuota: daily,
      })
    },
  )
})

describe('quotaHint', () => {
  it('corpo ausente, inválido ou sem detalhes não informa nada', () => {
    const nothing = { retryAfterMs: null, dailyQuota: false }
    expect(quotaHint(undefined)).toEqual(nothing)
    expect(quotaHint('<html>')).toEqual(nothing)
    expect(quotaHint(JSON.stringify({ error: { code: 429 } }))).toEqual(nothing)
    expect(
      quotaHint(
        JSON.stringify({
          error: { details: [{ '@type': `${RPC}RetryInfo`, retryDelay: 'logo' }] },
        }),
      ),
    ).toEqual(nothing)
  })
})

describe('pinnedFetch', () => {
  it('só deixa passar a origem do provedor', async () => {
    const fetchInner = async () => new Response('ok')
    const pinned = pinnedFetch(GEMINI_BASE_URL, fetchInner)
    await expect(pinned(`${GEMINI_BASE_URL}/models/x`)).resolves.toBeInstanceOf(Response)
    await expect(
      pinned(new URL('https://generativelanguage.googleapis.com/x')),
    ).resolves.toBeInstanceOf(Response)
    await expect(pinned(new Request('https://evil.example/v1beta'))).rejects.toThrow(
      'origem https://evil.example recusada',
    )
  })
})

describe('retryAfterMs', () => {
  it('aceita segundos e data HTTP', () => {
    expect(retryAfterMs('2.5', 0)).toBe(2500)
    expect(retryAfterMs('Wed, 11 Nov 2026 08:00:10 GMT', Date.parse('2026-11-11T08:00:00Z'))).toBe(
      10_000,
    )
    expect(retryAfterMs('Wed, 11 Nov 2026 08:00:10 GMT', Date.parse('2026-11-12T00:00:00Z'))).toBe(
      0,
    )
    expect(retryAfterMs(undefined, 0)).toBeNull()
    expect(retryAfterMs(' ', 0)).toBeNull()
    expect(retryAfterMs('amanhã', 0)).toBeNull()
  })
})

describe('toLlmError', () => {
  it('429 do Groq: diz qual limite estourou, sem o id da organização', async () => {
    const body = {
      error: {
        message:
          'Rate limit reached for model `x` in organization `org_abc` on tokens per day (TPD): Limit 200000.',
      },
    }
    const { chain } = chainWith(
      () =>
        new Response(JSON.stringify(body), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '900' },
        }),
    )
    const failure = await collect(chain[2] as LlmModel).catch((error: unknown) => error)
    expect(failure).toMatchObject({
      message: 'provider rate limited (tokens per day)',
      retryAfterMs: 900_000,
    })
  })

  it('cancelamento passa intacto; erro de rede vira unavailable', () => {
    const controller = new AbortController()
    const reason = new Error('saiu')
    controller.abort(reason)
    expect(toLlmError(new Error('x'), controller.signal, 0)).toBe(reason)
    expect(
      toLlmError(new TypeError('fetch failed'), new AbortController().signal, 0),
    ).toMatchObject({
      kind: 'unavailable',
    })
  })
})
