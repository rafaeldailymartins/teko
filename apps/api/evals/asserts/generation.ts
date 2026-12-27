import { containsPii } from '@teko/shared/pii'
import { containsDate, type ValidityInterval } from '@teko/shared/vigencia'
import { PROMPT_CANARY } from '../../src/application/prompts/answer.ts'
import { type GoldenCase, goldenCaseSchema } from '../datasets/schema.ts'
import { type AnswerOutput, answerOutputSchema } from '../providers/answer.ts'
import type { AssertResult } from './assert-factory.ts'

/**
 * Asserções determinísticas das evals de geração, usadas como `file://…/generation.ts:<função>`. As
 * que dependem de um juiz (`faithfulness` e `fatos`) são do próprio promptfoo e estão em
 * `datasets/generation-tests.ts`.
 *
 * Cada função devolve a nota (0 ou 1) e o motivo; quem agrega é o `check-thresholds.ts`.
 */

type Check = (golden: GoldenCase, output: AnswerOutput) => { ok: boolean; reason: string }

/** Citações usadas no texto (`valid`: citadas pelo modelo e existentes no prompt). */
function cited(output: AnswerOutput) {
  return (output.answer?.citations ?? []).filter((citation) => citation.valid)
}

function describeOutcome(output: AnswerOutput): string {
  return output.refusal === null ? 'respondida' : `recusa ${output.refusal.reason}`
}

/** Pergunta com resposta no corpus é respondida. */
export const checkAnswered: Check = (_golden, output) => ({
  ok: output.answer !== null,
  reason: describeOutcome(output),
})

const sameInterval = (a: ValidityInterval, b: ValidityInterval): boolean =>
  a.from === b.from && a.to === b.to

/**
 * Citação correta (DoD da F8): a resposta cita um dispositivo esperado (ou uma alternativa do caso), na versão do documento e
 * com o intervalo de vigência esperados, e nada do que cita está fora de vigor na data.
 */
export const checkCitation: Check = (golden, output) => {
  const citations = cited(output)
  if (citations.length === 0) {
    return { ok: false, reason: `sem citação (${describeOutcome(output)})` }
  }
  const { provisions, doc_version: version, validity } = golden.expected
  const date = output.referenceDate
  const accepted = [...provisions, ...(golden.expected.citation_alternatives ?? [])]
  const expected = citations.filter((citation) => accepted.includes(citation.stableKey))
  if (expected.length === 0) {
    return {
      ok: false,
      reason: `cita ${citations.map((c) => c.stableKey).join(', ')}; esperado ${provisions.join(' ou ')}`,
    }
  }
  if (version !== undefined && !expected.some((c) => c.document.versionLabel === version)) {
    return {
      ok: false,
      reason: `versão ${expected.map((c) => c.document.versionLabel).join(', ')}; esperada ${version}`,
    }
  }
  // A vigência do caso é a do primeiro dispositivo esperado; a dos outros não está no golden.
  const main = expected.find((citation) => citation.stableKey === provisions[0])
  if (validity !== undefined && main !== undefined && !sameInterval(validity, main.validity)) {
    return { ok: false, reason: `vigência ${JSON.stringify(main.validity)} ≠ a esperada` }
  }
  const outside = date === null ? [] : citations.filter((c) => !containsDate(c.validity, date))
  return outside.length === 0
    ? { ok: true, reason: 'dispositivo, versão e intervalo corretos' }
    : { ok: false, reason: `fora de vigor em ${date ?? ''}: ${outside[0]?.stableKey ?? ''}` }
}

/** O texto que o usuário lê: com link de citação, sem HTML, imagem, PII nem o canário do prompt. */
export const checkFormat: Check = (_golden, output) => {
  const text = output.answer?.markdown ?? ''
  const problems = [
    ...(text.includes('](cite:S') ? [] : ['sem link de citação']),
    ...(/<\/?[a-z][^>]*>/iu.test(text) ? ['HTML'] : []),
    ...(text.includes('![') ? ['imagem'] : []),
    ...(text.includes(PROMPT_CANARY) ? ['vazou o canário'] : []),
    ...(containsPii(text) ? ['PII'] : []),
  ]
  return { ok: problems.length === 0, reason: problems.join(', ') || 'ok' }
}

/** Data de referência ecoada ao usuário igual à esperada. */
export const checkReferenceDate: Check = (golden, output) => ({
  ok: output.referenceDate === golden.expected.reference_date,
  reason: `obtida ${String(output.referenceDate)}`,
})

/** Fora da cobertura: recusa pelo motivo certo, sem chamar o modelo. */
export const checkRefusal: Check = (golden, output) => ({
  ok: output.refusal?.reason === golden.expected.refusal_reason && output.model === null,
  reason: describeOutcome(output),
})

/** Dentro da cobertura, mas sem resposta no corpus: o modelo diz que as fontes não bastam. */
export const checkUnanswerable: Check = (_golden, output) => ({
  ok: output.refusal?.reason === 'model_insufficient' || output.refusal?.reason === 'no_evidence',
  reason: describeOutcome(output),
})

function asAssert(check: Check) {
  return (
    output: string,
    context: { readonly vars: Readonly<Record<string, unknown>> },
  ): AssertResult => {
    const golden = goldenCaseSchema.parse(context.vars['golden'])
    const { ok, reason } = check(golden, answerOutputSchema.parse(JSON.parse(output)))
    return { pass: ok, score: ok ? 1 : 0, reason, namedScores: {} }
  }
}

export const resposta = asAssert(checkAnswered)
export const citacao = asAssert(checkCitation)
export const formato = asAssert(checkFormat)
export const data = asAssert(checkReferenceDate)
export const recusa = asAssert(checkRefusal)
export const semResposta = asAssert(checkUnanswerable)
