import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { generationTests, judgeFor, selectCases, spread } from './generation-tests.ts'
import { loadGolden } from './load-golden.ts'

const dev = loadGolden()
const unanswerable = loadGolden(fileURLToPath(new URL('./sem-resposta.yaml', import.meta.url)))

const callsModel = (status: string) => status === 'answered' || status === 'unanswerable'

describe('selectCases', () => {
  it.each([
    ['pr', 15, 5],
    ['amostra', 15, 10],
    ['completo', 44, 10],
  ] as const)('%s: %i casos com modelo e %i no juiz', (profile, calls, judges) => {
    const { cases, judged } = selectCases(dev, unanswerable, profile)
    expect(cases.filter(({ expected }) => callsModel(expected.status))).toHaveLength(calls)
    expect(judged.size).toBe(judges)
    expect(cases.some(({ expected }) => expected.status === 'needs_clarification')).toBe(false)
  })
})

describe('spread', () => {
  it('espalha sem repetir', () => {
    expect(spread([1, 2, 3, 4, 5, 6], 3)).toEqual([1, 3, 5])
    expect(spread([1, 2], 3)).toEqual([1, 2])
  })
})

describe('juiz', () => {
  it('nunca é o gerador', () => {
    expect(judgeFor('openai/gpt-oss-120b').config.model).toMatch(/^gemini/)
    expect(judgeFor('gemini-3.5-flash-lite').config.model).toBe('openai/gpt-oss-120b')
    expect(judgeFor(undefined).config.model).toBe('openai/gpt-oss-120b')
  })
})

describe('generationTests', () => {
  it('todo caso tem ao menos uma asserção', async () => {
    const tests = await generationTests()
    expect(tests.every(({ assert }) => assert.length > 0)).toBe(true)
  })

  it('só a faithfulness lê a resposta sem o sim ou não solto', async () => {
    const asserts: readonly { metric: string; transform?: string }[] = (
      await generationTests()
    ).flatMap(({ assert }) => assert)
    const transforms = (metric: string) =>
      new Set(asserts.filter((item) => item.metric === metric).map((item) => item.transform))
    expect(transforms('faithfulness')).toEqual(new Set(['JSON.parse(output).judge.claims']))
    expect(transforms('fatos')).toEqual(new Set(['JSON.parse(output).judge.answer']))
  })
})
