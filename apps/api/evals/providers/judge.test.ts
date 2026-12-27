import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from '../../test/setup/temp-dir.ts'
import {
  createJudge,
  GEMINI_JUDGE_MODEL,
  GROQ_JUDGE_MODEL,
  type JudgeDeps,
  recordJudgement,
  toMessages,
} from './judge.ts'

const INTERVAL_MS = 20_000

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

function harness(
  replies: Response[],
  apiKey: string | undefined = 'teste',
  model: JudgeDeps['model'] = GROQ_JUDGE_MODEL,
) {
  const urls: string[] = []
  const slept: number[] = []
  let calls = 0
  let time = 0
  const deps: JudgeDeps = {
    model,
    apiKey,
    intervalMs: INTERVAL_MS,
    now: () => time,
    sleep: async (ms) => {
      slept.push(ms)
      time += ms
    },
    fetch: (async (url: unknown) => {
      urls.push(String(url))
      calls += 1
      return replies.shift() ?? ok()
    }) as typeof fetch,
  }
  return { judge: createJudge(deps), slept, urls, calls: () => calls }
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
    expect(slept).toEqual([INTERVAL_MS])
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

  it('o Gemini julga pelo mesmo protocolo, no host dele', async () => {
    const { judge, urls } = harness([], 'teste', GEMINI_JUDGE_MODEL)
    await judge('a', 0)
    expect(urls[0]).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\/.*chat\/completions$/)
  })
})

describe('recordJudgement', () => {
  it('guarda uma linha por chamada, com o caso, a etapa e o texto ou o erro', () => {
    const file = join(tempDir('teko-juiz-'), 'reports', 'juiz.jsonl')
    const call = { model: GROQ_JUDGE_MODEL, prompt: 'p' } as const
    const context = { prompt: { label: 'nli' }, vars: { golden: { id: 'caso' } } }
    recordJudgement({ ...call, context }, { output: 'Yes.' }, file)
    recordJudgement({ ...call, context: undefined }, { error: 'caiu' }, file)
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n')
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { case: 'caso', step: 'nli', model: GROQ_JUDGE_MODEL, prompt: 'p', output: 'Yes.' },
      { case: null, step: null, model: GROQ_JUDGE_MODEL, prompt: 'p', error: 'caiu' },
    ])
  })
})
