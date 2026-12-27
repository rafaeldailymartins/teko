import { describe, expect, it } from 'vitest'
import { createJudge, JUDGE_INTERVAL_MS, type JudgeDeps, toMessages } from './judge.ts'

const ok = () =>
  Response.json({
    choices: [{ message: { content: '{"pass":true}' } }],
    usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
  })
const limited = (retryAfter: string) =>
  new Response('{}', {
    status: 429,
    headers: { 'retry-after': retryAfter, 'x-ratelimit-reset-requests': '14m24s' },
  })

function harness(replies: Response[], apiKey: string | undefined = 'teste') {
  const slept: number[] = []
  let calls = 0
  let time = 0
  const deps: JudgeDeps = {
    apiKey,
    intervalMs: JUDGE_INTERVAL_MS,
    now: () => time,
    sleep: async (ms) => {
      slept.push(ms)
      time += ms
    },
    fetch: (async () => {
      calls += 1
      return replies.shift() ?? ok()
    }) as typeof fetch,
  }
  return { judge: createJudge(deps), slept, calls: () => calls }
}

describe('toMessages', () => {
  it('aceita a lista de mensagens em JSON e o texto puro', () => {
    const messages = [{ role: 'system', content: 'julgue' }]
    expect(toMessages(JSON.stringify(messages))).toEqual(messages)
    expect(toMessages('julgue')).toEqual([{ role: 'user', content: 'julgue' }])
    expect(toMessages('{"a":1}')).toEqual([{ role: 'user', content: '{"a":1}' }])
  })
})

describe('createJudge', () => {
  it('espaça as chamadas e devolve o texto com os tokens', async () => {
    const { judge, slept } = harness([])
    await expect(judge('a', 0)).resolves.toEqual({
      output: '{"pass":true}',
      tokenUsage: { prompt: 3, completion: 2, total: 5 },
    })
    await judge('b', 0)
    expect(slept).toEqual([JUDGE_INTERVAL_MS])
  })

  it('no 429 espera o retry-after, nunca a reposição da cota diária', async () => {
    const { judge, slept } = harness([limited('30')])
    await expect(judge('a', 0)).resolves.toMatchObject({ output: '{"pass":true}' })
    expect(slept).toEqual([31_000])
  })

  it('cota do dia esgotada falha na hora', async () => {
    const { judge, slept } = harness([limited('864')])
    await expect(judge('a', 0)).rejects.toThrow(/cota diária/)
    expect(slept).toEqual([])
  })

  it('desiste depois de cinco tentativas, e um 4xx não se repete', async () => {
    const down = harness(Array.from({ length: 5 }, () => limited('1')))
    await expect(down.judge('a', 0)).rejects.toThrow(/5 tentativas/)
    expect(down.calls()).toBe(5)
    const denied = harness([new Response('chave', { status: 401 })])
    await expect(denied.judge('a', 0)).rejects.toThrow(/401: chave/)
    expect(denied.calls()).toBe(1)
  })

  it('sem chave não chama o Groq', async () => {
    const { judge, calls } = harness([], '')
    await expect(judge('a', 0)).rejects.toThrow(/GROQ_API_KEY/)
    expect(calls()).toBe(0)
  })
})
