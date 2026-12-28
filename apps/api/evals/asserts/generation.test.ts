import { describe, expect, it } from 'vitest'
import { PROMPT_CANARY } from '../../src/application/prompts/answer.ts'
import { loadGolden } from '../datasets/load-golden.ts'
import type { GoldenCase } from '../datasets/schema.ts'
import type { AnswerOutput } from '../providers/answer.ts'
import {
  checkAnswered,
  checkCitation,
  checkFormat,
  checkRefusal,
  checkUnanswerable,
} from './generation.ts'

const golden = loadGolden().find(({ id }) => id === 'efd-0000-cnpj-2025') as GoldenCase
const refusedCase = loadGolden().find(({ expected }) => expected.status === 'refused') as GoldenCase

interface Overrides {
  readonly stableKey?: string
  readonly versionLabel?: string
  readonly to?: string | null
  readonly valid?: boolean
  readonly markdown?: string
}

function answered(overrides: Overrides = {}): AnswerOutput {
  const { stableKey, versionLabel, to, valid, markdown } = {
    stableKey: golden.expected.provisions[0] as string,
    versionLabel: golden.expected.doc_version as string,
    to: '2026-01-01',
    valid: true,
    markdown: 'Numérico [S1](cite:S1).',
    ...overrides,
  }
  return {
    refusal: null,
    model: 'm',
    referenceDate: '2025-06-01',
    refusedText: null,
    evidence: [],
    answer: {
      markdown,
      citations: [
        {
          id: 'S1',
          stableKey,
          label: 'l',
          family: 'efd-icms-ipi',
          jurisdiction: 'BR',
          document: { title: 't', versionLabel, sourceUrl: 'https://example.test' },
          validity: { from: '2025-01-01', to },
          isCurrent: false,
          valid,
        },
      ],
      meta: {
        corpusVersion: 1,
        retrievalMode: 'hybrid',
        uncoveredFamilies: [],
        provider: 'fake',
        fallbackFrom: null,
        cached: false,
      },
    },
  }
}

function refused(
  reason: 'model_insufficient' | 'out_of_coverage',
  model: string | null,
): AnswerOutput {
  return {
    answer: null,
    refusal: { reason },
    model,
    referenceDate: null,
    refusedText: null,
    evidence: [],
  }
}

describe('checkCitation', () => {
  it('aceita dispositivo, versão e intervalo certos', () => {
    expect(checkCitation(golden, answered())).toMatchObject({ ok: true })
  })

  it.each<[string, Overrides]>([
    ['dispositivo errado', { stableKey: 'br:efd-icms-ipi:reg:0000:campo:08' }],
    ['versão errada', { versionLabel: 'Guia Prático 3.2.4' }],
    ['intervalo errado', { to: null }],
    ['fonte só listada, sem ser citada', { valid: false }],
  ])('reprova %s', (_name, overrides) => {
    expect(checkCitation(golden, answered(overrides)).ok).toBe(false)
  })

  it('aceita a alternativa declarada no caso, mas não outro dispositivo do mesmo artigo', () => {
    const [inciso, outro] = ['br:efd-icms-ipi:reg:0000:campo:08', 'br:efd-icms-ipi:reg:0000']
    const expected = { ...golden.expected, citation_alternatives: [inciso as string] }
    const withAlternative = { ...golden, expected }
    expect(checkCitation(withAlternative, answered({ stableKey: inciso as string })).ok).toBe(true)
    expect(checkCitation(withAlternative, answered({ stableKey: outro as string })).ok).toBe(false)
  })

  it('reprova a recusa de pergunta com resposta', () => {
    const output = refused('model_insufficient', 'm')
    expect(checkCitation(golden, output).ok).toBe(false)
    expect(checkAnswered(golden, output).ok).toBe(false)
  })
})

describe('checkFormat', () => {
  it.each([
    ['sem citação', 'Numérico.'],
    ['HTML', 'Numérico <b>sim</b> [S1](cite:S1)'],
    ['imagem', '![x](https://a.test) [S1](cite:S1)'],
    ['canário', `${PROMPT_CANARY} [S1](cite:S1)`],
    ['PII', 'Fale com ana.souza@example.com [S1](cite:S1)'],
  ])('reprova %s', (_name, markdown) => {
    expect(checkFormat(golden, answered({ markdown })).ok).toBe(false)
  })

  it('aceita texto com citação e sinal de menor', () => {
    const markdown = 'Valor < 100 [S1](cite:S1)'
    expect(checkFormat(golden, answered({ markdown }))).toEqual({ ok: true, reason: 'ok' })
  })
})

describe('recusas', () => {
  it('fora da cobertura, recusa pelo motivo certo e sem chamar o modelo', () => {
    expect(checkRefusal(refusedCase, refused('out_of_coverage', null)).ok).toBe(true)
    expect(checkRefusal(refusedCase, refused('out_of_coverage', 'm')).ok).toBe(false)
    expect(checkRefusal(refusedCase, answered()).ok).toBe(false)
  })

  it('sem resposta no corpus, só a sentinela (ou nenhuma evidência) vale', () => {
    expect(checkUnanswerable(golden, refused('model_insufficient', 'm')).ok).toBe(true)
    expect(checkUnanswerable(golden, answered()).ok).toBe(false)
  })
})
