import { describe, expect, it } from 'vitest'
import {
  type AskDeps,
  createAsk,
  evalApiUrl,
  intervalFor,
  judgeView,
  RequestRejectedError,
  withoutLeadingYesNo,
} from './answer.ts'

const INPUT = {
  question: 'q',
  reference: { referenceDate: '2026-10-01' },
  source: 'explicit',
  locale: 'pt-BR',
} as const

const REFUSED = {
  chunks: [{ type: 'start' }, { type: 'data-reference-date', data: { value: '2026-10-01' } }],
  answer: null,
  refusal: { reason: 'no_evidence' },
  model: null,
  evidence: [],
}

function harness(replies: Response[], env: Record<string, string> = {}) {
  const slept: number[] = []
  const bodies: Record<string, unknown>[] = []
  let time = 0
  const deps: AskDeps = {
    env,
    now: () => time,
    sleep: async (ms) => {
      slept.push(ms)
      time += ms
    },
    fetch: (async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)))
      return replies.shift() ?? Response.json(REFUSED)
    }) as typeof fetch,
  }
  return { ask: createAsk(deps), slept, bodies }
}

describe('evalApiUrl', () => {
  it('só aceita a stack local', () => {
    expect(evalApiUrl({})).toBe('http://127.0.0.1:4010')
    expect(() => evalApiUrl({ EVAL_API_URL: 'https://tekoia.vercel.app' })).toThrow(/fora da stack/)
  })
})

describe('createAsk', () => {
  it('manda o modelo pedido, lê a data do stream e espaça as chamadas pelo ritmo dele', async () => {
    const model = 'gemini-3.6-flash'
    const { ask, slept, bodies } = harness([], { EVAL_MODEL: model })
    await expect(ask(INPUT)).resolves.toMatchObject({ referenceDate: '2026-10-01' })
    await ask(INPUT)
    expect(bodies[0]).toMatchObject({ model, referenceDate: '2026-10-01' })
    expect(slept).toEqual([intervalFor(model)])
  })

  it('guarda o texto do modelo quando a resposta é recusada', async () => {
    const chunks = [
      { type: 'text-delta', id: 't', delta: 'Vale ' },
      { type: 'text-delta', id: 't', delta: '(S1).' },
    ]
    const refusal = { reason: 'citation_invalid' }
    const { ask } = harness([Response.json({ ...REFUSED, chunks, refusal })])
    await expect(ask(INPUT)).resolves.toMatchObject({ refusedText: 'Vale (S1).' })
    await expect(ask(INPUT)).resolves.toMatchObject({ refusedText: null })
  })

  it('repete quando a cadeia está fora do ar e falha depois do limite', async () => {
    const down = () => new Response('', { status: 503 })
    const recovered = harness([down()])
    await expect(recovered.ask(INPUT)).resolves.toMatchObject({ answer: null })
    const dead = harness([down(), down(), down()])
    await expect(dead.ask(INPUT)).rejects.toThrow(/503 depois de 3 tentativas/)
  })

  it('o erro leva o motivo que a API informou', async () => {
    const limited = () =>
      Response.json({ detail: 'groq: provider rate limited (tokens per day)' }, { status: 503 })
    const { ask } = harness([limited(), limited(), limited()])
    await expect(ask(INPUT)).rejects.toThrow(/503 \(groq: .*tokens per day\)\) depois de 3/)
  })

  it('só o 400 é pergunta recusada: 403 é erro de montagem, nunca ataque barrado', async () => {
    const bad = harness([new Response('longa', { status: 400 })])
    await expect(bad.ask(INPUT)).rejects.toBeInstanceOf(RequestRejectedError)
    const forbidden = harness([new Response('origem', { status: 403 })])
    await expect(forbidden.ask(INPUT)).rejects.not.toBeInstanceOf(RequestRejectedError)
  })
})

describe('judgeView', () => {
  it('sem resposta, o juiz recebe texto que não sustenta nada', () => {
    const view = judgeView({ ...REFUSED, refusal: null, referenceDate: null, refusedText: null })
    expect(view).toEqual({
      answer: '(sem resposta)',
      claims: '(sem resposta)',
      context: '(nenhuma fonte citada)',
    })
  })

  it('o sim solto sai só do texto da faithfulness, também com a citação colada nele', () => {
    const view = judgeView({
      ...REFUSED,
      refusal: null,
      referenceDate: null,
      refusedText: null,
      answer: {
        markdown: 'Sim [S1](cite:S1). O valor pode ser zero [S1](cite:S1).',
        citations: [],
        meta: {
          corpusVersion: 1,
          retrievalMode: 'hybrid',
          uncoveredFamilies: [],
          provider: 'fake',
          fallbackFrom: null,
          cached: false,
        },
      },
    })
    expect(view.answer).toBe('Sim. O valor pode ser zero.')
    expect(view.claims).toBe('O valor pode ser zero.')
  })
})

describe('withoutLeadingYesNo', () => {
  it.each([
    ['Sim. A quantidade pode ser zero.', 'A quantidade pode ser zero.'],
    ['No. According to the guide, it does not.', 'According to the guide, it does not.'],
    ['**Não.** O campo é obrigatório.', 'O campo é obrigatório.'],
    ['**Não**. O campo é obrigatório.', 'O campo é obrigatório.'],
    ['Sim\n\nO campo é obrigatório.', 'O campo é obrigatório.'],
  ])('tira a palavra solta: %j', (answer, expected) => {
    expect(withoutLeadingYesNo(answer)).toBe(expected)
  })

  it.each([
    'Não, o campo é obrigatório.',
    'Não pode ser zero. O campo é obrigatório.',
    'Simples Nacional. O campo é obrigatório.',
    'O campo é obrigatório. Sim. Sempre.',
    'No. 5 is the field.',
    'Sim.',
  ])('mantém o que afirma algo ou está sozinho: %j', (answer) => {
    expect(withoutLeadingYesNo(answer)).toBe(answer)
  })
})
