import { fileURLToPath } from 'node:url'
import { GEMINI_JUDGE_MODEL, GROQ_JUDGE_MODEL } from '../providers/judge.ts'
import { GoldenSplit, goldenPath, loadGolden } from './load-golden.ts'
import type { GoldenCase } from './schema.ts'

/**
 * Testes das evals de geração (F8, mudança OpenSpec `add-generation-evals`): o conjunto `dev` do
 * golden, menos os ambíguos (a clarificação acontece antes do modelo e as evals de retrieval já a
 * medem), mais os casos de `sem-resposta.yaml`.
 *
 * - `EVAL_PROFILE=pr`: 15 casos com chamada ao modelo, 5 com juiz; `completo` (padrão): todos;
 *   `amostra`: os 15 do `pr`, com 10 no juiz, para os modelos de cota diária baixa.
 * - `EVAL_MODEL`: o modelo avaliado (ver `providers/answer.ts`), que decide o juiz.
 *
 * As recusas por cobertura não chamam o modelo: entram em todos os perfis.
 */

export const EvalProfile = { Pr: 'pr', Amostra: 'amostra', Completo: 'completo' } as const
export type EvalProfile = (typeof EvalProfile)[keyof typeof EvalProfile]

const JUDGED_CASES: Readonly<Record<EvalProfile, number>> = { pr: 5, amostra: 10, completo: 10 }
/** Casos com resposta nos perfis menores; os outros 3 são de `sem-resposta.yaml`. */
const SAMPLE_ANSWERED = 12

/**
 * O juiz nunca é o gerador: Groq julga o Gemini e o Gemini julga o Groq. Os dois vão pelo provider
 * próprio, que respeita as cotas e guarda o texto de cada julgamento (`providers/judge.ts`).
 */
export function judgeFor(model: string | undefined) {
  const judge = model === GROQ_JUDGE_MODEL ? GEMINI_JUDGE_MODEL : GROQ_JUDGE_MODEL
  return { id: 'file://../providers/judge.ts', config: { model: judge, temperature: 0 } }
}

/** `count` itens espalhados pela lista (ela vem agrupada por família), sempre os mesmos. */
export function spread<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) {
    return [...items]
  }
  return Array.from(
    { length: count },
    (_, index) => items[Math.floor((index * items.length) / count)] as T,
  )
}

const ASSERTS = 'file://../asserts/generation.ts'

function deterministicAsserts(golden: GoldenCase) {
  const check = (metric: string, name: string) => ({
    type: 'javascript',
    value: `${ASSERTS}:${name}`,
    metric,
  })
  const byStatus = {
    answered: [
      check('resposta', 'resposta'),
      check('citacao_correta', 'citacao'),
      check('formato', 'formato'),
    ],
    refused: [check('recusa', 'recusa')],
    unanswerable: [check('sem_resposta', 'semResposta')],
    needs_clarification: [],
  } as const
  return [
    ...byStatus[golden.expected.status],
    // A data padrão sai do relógio da API, que na stack é o de verdade.
    ...(golden.reference_source === 'default' ? [] : [check('data_referencia', 'data')]),
  ]
}

/**
 * As duas métricas com juiz. O contexto são só as fontes que a resposta cita: é mais estrito que o
 * prompt inteiro (afirmação apoiada numa fonte não citada conta como não sustentada) e cabe no
 * limite de tokens por minuto do juiz.
 */
function judgedAsserts(golden: GoldenCase) {
  return [
    {
      type: 'context-faithfulness',
      metric: 'faithfulness',
      threshold: 0.9,
      // Sem o "Sim." ou "No." solto (`withoutLeadingYesNo`); a rubrica abaixo lê a resposta inteira.
      transform: 'JSON.parse(output).judge.claims',
      contextTransform: 'JSON.parse(output).judge.context',
    },
    {
      type: 'llm-rubric',
      metric: 'fatos',
      transform: 'JSON.parse(output).judge.answer',
      value: [
        'A resposta é compatível com o trecho oficial abaixo e responde à pergunta com ele.',
        'Aceite paráfrase: "N 014*" é o mesmo que "numérico, com 14 posições". Reprove se ela',
        'contradiz o trecho ou deixa de fora o que foi perguntado.',
        `Pergunta: ${golden.question}`,
        `Trecho oficial: ${golden.source_quote}`,
      ].join('\n'),
    },
  ]
}

export function selectCases(
  dev: readonly GoldenCase[],
  unanswerable: readonly GoldenCase[],
  profile: EvalProfile,
) {
  const answered = dev.filter((golden) => golden.expected.status === 'answered')
  const chosen = profile === EvalProfile.Completo ? answered : spread(answered, SAMPLE_ANSWERED)
  const judged = new Set(spread(chosen, JUDGED_CASES[profile]).map((golden) => golden.id))
  const refused = dev.filter((golden) => golden.expected.status === 'refused')
  const insufficient = profile === EvalProfile.Completo ? unanswerable : unanswerable.slice(0, 3)
  return { cases: [...chosen, ...insufficient, ...refused], judged }
}

function profileOf(raw: string | undefined): EvalProfile {
  const profile = raw || EvalProfile.Completo
  const known = Object.values(EvalProfile).find((value) => value === profile)
  if (known === undefined) {
    throw new Error(`EVAL_PROFILE desconhecido: ${profile}`)
  }
  return known
}

export async function generationTests() {
  const { cases, judged } = selectCases(
    loadGolden(goldenPath(GoldenSplit.Dev)),
    loadGolden(fileURLToPath(new URL('./sem-resposta.yaml', import.meta.url))),
    profileOf(process.env['EVAL_PROFILE']),
  )
  // `EVAL_JUDGE=off`: só para conferir o harness com o LLM fake; o gate reprova sem as métricas.
  const withJudge = process.env['EVAL_JUDGE'] !== 'off'
  return cases.map((golden) => ({
    description: golden.id,
    vars: { question: golden.question, query: golden.question, golden },
    assert: [
      ...deterministicAsserts(golden),
      ...(withJudge && judged.has(golden.id) ? judgedAsserts(golden) : []),
    ],
    options: { provider: judgeFor(process.env['EVAL_MODEL']) },
    metadata: { tags: golden.tags },
  }))
}
