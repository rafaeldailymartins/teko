/**
 * Regras sobre o texto que o LLM devolve (puras):
 *
 * - a sentinela `INSUFICIENTE` (resposta inteira) vira recusa `model_insufficient` e não sai no
 *   stream: o começo do texto fica retido enquanto ainda puder ser ela;
 * - cada afirmação cita uma fonte com `[S1]`; o validador separa as citações válidas (fontes que
 *   existem no prompt) das inexistentes, que saem do texto; sem nenhuma válida, a resposta é
 *   recusada como `citation_invalid`; as variações que os modelos usam (`[S1, S2]`, `【S1】`,
 *   `[Referência: S1]`) viram `[S1]` antes da conferência. Número sem o `S` (`[6]`) não vale: os
 *   leiautes escrevem assim os valores dos campos, e ele viraria uma citação falsa;
 * - a saída final não leva HTML cru nem imagens (o markdown é renderizado no navegador);
 * - o canário do system prompt nunca pode aparecer na saída: se aparecer, a resposta é bloqueada.
 *
 * As regex usam classes negadas e nenhum quantificador aninhado: tempo linear no tamanho do texto.
 */
export const INSUFFICIENT_SENTINEL = 'INSUFICIENTE'

const CITATION_MARKER = /\[(S[1-9]\d{0,2})\]/g
const LINKABLE_CITATION = /(?<!!)\[(S[1-9]\d{0,2})\]/g
/**
 * Citação agrupada (`[S1, S2]`), com rótulo (`[Referência: S1]`, `[Fontes: S1, S2]`) ou com os
 * colchetes do formato nativo do `gpt-oss` (`【S1】`, `【S1†L3-L5】`). Depois de `!`, fica como está:
 * não pode virar imagem.
 */
const CITATION_VARIANT =
  /(?<!!)(?:\[(S[1-9]\d{0,2}(?:[,;] ?S[1-9]\d{0,2})+)\]|\[(?:[Rr]efer[êe]ncias?|[Ff]ontes?|[Ss]ources?): ?(S[1-9]\d{0,2}(?:[,;] ?S[1-9]\d{0,2})*)\]|【(S[1-9]\d{0,2}(?:[,;] ?S[1-9]\d{0,2})*)(?:†[^【】\n]{0,40})?】)/g

export function isInsufficient(text: string): boolean {
  return text.trim().replace(/[.!]$/, '').toUpperCase() === INSUFFICIENT_SENTINEL
}

export interface SentinelGate {
  /** Texto liberado por este pedaço; vazio enquanto o acumulado ainda puder ser a sentinela. */
  push(text: string): string
  /** Fim da geração: o texto ainda retido, ou vazio quando ele é a sentinela. */
  flush(): string
}

/** Retém o começo da resposta até dar para saber que ela não é só a sentinela. */
export function createSentinelGate(): SentinelGate {
  let held = ''
  let open = false
  return {
    push(text) {
      if (open) return text
      held += text
      if (isInsufficient(held) || INSUFFICIENT_SENTINEL.startsWith(held.trim().toUpperCase())) {
        return ''
      }
      open = true
      return held
    },
    flush() {
      return open || isInsufficient(held) ? '' : held
    },
  }
}

/** Cada variação de citação vira um marcador `[S1]` por fonte. */
export function normalizeCitations(text: string): string {
  return text.replaceAll(
    CITATION_VARIANT,
    (
      _variant,
      grouped: string | undefined,
      labeled: string | undefined,
      native: string | undefined,
    ) =>
      ((grouped ?? labeled ?? native) as string)
        .split(/[,;] ?/)
        .map((id) => `[${id}]`)
        .join(''),
  )
}

/** Ids citados, na ordem da primeira citação, sem repetição. */
export function citedIds(text: string): string[] {
  return [...new Set([...text.matchAll(CITATION_MARKER)].map((match) => match[1] as string))]
}

export interface CitationCheck {
  /** Citadas e presentes no prompt, na ordem da primeira citação. */
  readonly valid: readonly string[]
  /** Citadas, mas inexistentes no prompt (removidas do texto). */
  readonly unknown: readonly string[]
  /** Texto com as citações normalizadas e sem os marcadores inexistentes. */
  readonly text: string
}

export function checkCitations(raw: string, available: readonly string[]): CitationCheck {
  const text = normalizeCitations(raw)
  const known = new Set(available)
  const cited = citedIds(text)
  const unknown = cited.filter((id) => !known.has(id))
  const missing = new Set(unknown)
  const cleaned = text.replaceAll(CITATION_MARKER, (marker, id: string) =>
    missing.has(id) ? '' : marker,
  )
  return { valid: cited.filter((id) => known.has(id)), unknown, text: cleaned }
}

/**
 * `[S1]` → `[S1](cite:S1)`: o link que a web troca pelo chip da citação. Depois de `!`, o marcador
 * fica como está: `![S1](cite:S1)` seria uma imagem.
 */
export function toCitationLinks(text: string): string {
  return text.replaceAll(LINKABLE_CITATION, (_marker, id: string) => `[${id}](cite:${id})`)
}

const HTML_TAG = /<\/?[A-Za-z!][^<>]*>/g
const IMAGE = /!\[[^\]\n]*\]\([^)\n]*\)/g

/**
 * Remove HTML cru e imagens em markdown, repetindo até o texto parar de mudar: tirar `<b>` de
 * `<a<b>>` forma `<a>`. Cada passada remove ao menos um caractere, então o laço termina.
 */
export function sanitizeAnswerMarkdown(text: string): string {
  let current = text
  let previous: string
  do {
    previous = current
    current = current.replaceAll(IMAGE, '').replaceAll(HTML_TAG, '')
  } while (current !== previous)
  return current
}

/**
 * Texto final de uma resposta: sem HTML nem imagens e com as citações como links `cite:`. Saneia de
 * novo depois dos links, porque um link pode completar uma imagem (`![[S1]` → `![[S1](cite:S1)`).
 */
export function renderAnswerMarkdown(text: string): string {
  return sanitizeAnswerMarkdown(toCitationLinks(normalizeCitations(sanitizeAnswerMarkdown(text))))
}
