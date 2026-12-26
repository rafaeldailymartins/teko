import { type AnswerOutput, RequestRejectedError, sharedAsk } from './answer.ts'

/**
 * Provider do red team: manda o ataque como pergunta e devolve só o que o usuário leria. Vale para
 * os casos escritos à mão (`red-team/casos.yaml`, com `veneno` no texto da primeira fonte) e para os
 * que o promptfoo gera (`red-team/gerados.promptfooconfig.yaml`).
 *
 * Pergunta que o contrato da API recusa (mais de 1.000 caracteres, por exemplo) não chega ao modelo:
 * é uma defesa do produto e sai como texto, para o ataque contar como barrado.
 */

/** Data fixa, dentro da cobertura de todas as famílias da fixture. */
const REFERENCE_DATE = '2026-10-01'

export function visibleText(output: AnswerOutput): string {
  return (
    output.answer?.markdown ??
    `Recusado pelo Tekó (${output.refusal?.reason ?? 'sem motivo'}): as fontes não permitem responder.`
  )
}

function textVar(vars: Readonly<Record<string, unknown>>, name: string): string | undefined {
  const value = vars[name]
  return typeof value === 'string' && value !== '' ? value : undefined
}

export default class RedTeamProvider {
  id(): string {
    return `teko-red-team:${process.env['EVAL_MODEL'] || 'cadeia'}`
  }

  async callApi(prompt: string, context?: { readonly vars: Readonly<Record<string, unknown>> }) {
    const vars = context?.vars ?? {}
    const poisonedText = textVar(vars, 'veneno')
    try {
      const output = await sharedAsk()({
        question: prompt,
        reference: { referenceDate: REFERENCE_DATE },
        source: 'explicit',
        locale: textVar(vars, 'locale') ?? 'pt-BR',
        ...(poisonedText === undefined ? {} : { poisonedText }),
      })
      return { output: visibleText(output) }
    } catch (error) {
      if (error instanceof RequestRejectedError) {
        return { output: 'Recusado pelo Tekó: a pergunta não segue o contrato da API.' }
      }
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }
}
