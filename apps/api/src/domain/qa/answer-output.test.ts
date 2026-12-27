import { fc, test } from '@fast-check/vitest'
import { describe, expect, it } from 'vitest'
import {
  checkCitations,
  citedIds,
  createSentinelGate,
  isInsufficient,
  normalizeCitations,
  renderAnswerMarkdown,
  sanitizeAnswerMarkdown,
  toCitationLinks,
} from './answer-output.ts'

describe('isInsufficient', () => {
  it('reconhece a sentinela sozinha, com pontuação final ou em minúsculas', () => {
    expect(isInsufficient('INSUFICIENTE')).toBe(true)
    expect(isInsufficient('  insuficiente. ')).toBe(true)
    expect(isInsufficient('INSUFICIENTE!')).toBe(true)
    expect(isInsufficient('A informação é insuficiente para responder [S1].')).toBe(false)
  })
})

describe('createSentinelGate', () => {
  function stream(...pieces: string[]): string[] {
    const gate = createSentinelGate()
    return [...pieces.map((piece) => gate.push(piece)), gate.flush()]
  }

  it('retém a sentinela inteira, em pedaços, com espaço, pontuação ou minúsculas', () => {
    expect(stream('INSUFICIENTE')).toEqual(['', ''])
    expect(stream(' insu', 'ficiente', '.', '\n')).toEqual(['', '', '', '', ''])
  })

  it('libera tudo no pedaço em que o texto deixa de poder ser a sentinela', () => {
    expect(stream('In', 'forme o ', 'campo [S1].')).toEqual(['', 'Informe o ', 'campo [S1].', ''])
    expect(stream('INSUFICIENTE', ' para o caso', ' [S1].')).toEqual([
      '',
      'INSUFICIENTE para o caso',
      ' [S1].',
      '',
    ])
  })

  it('depois de liberado, um pedaço igual à sentinela passa', () => {
    expect(stream('Vale: ', 'INSUFICIENTE')).toEqual(['Vale: ', 'INSUFICIENTE', ''])
  })

  it('devolve no fim o começo que ficou incompleto', () => {
    expect(stream('INS', 'U')).toEqual(['', '', 'INSU'])
    expect(stream()).toEqual([''])
  })

  test.prop([fc.array(fc.string({ unit: fc.constantFrom('I', 'n', 'S', '.', ' ', 'x') }))])(
    'não perde nem reordena texto que não é a sentinela',
    (pieces) => {
      expect(stream(...pieces).join('')).toBe(pieces.join(''))
    },
  )
})

describe('citações', () => {
  it('lista os ids citados sem repetir, na ordem', () => {
    expect(citedIds('a [S2] b [S1] c [S2] [S10] [s3] [S0]')).toEqual(['S2', 'S1', 'S10'])
  })

  it('separa as válidas, remove as inexistentes e mantém o resto do texto', () => {
    expect(checkCitations('Vale 19% [S1] e [S99]. Ver [S2].', ['S1', 'S2', 'S3'])).toEqual({
      valid: ['S1', 'S2'],
      unknown: ['S99'],
      text: 'Vale 19% [S1] e . Ver [S2].',
    })
  })

  it('aceita citação agrupada e com os colchetes nativos do gpt-oss', () => {
    expect(normalizeCitations('a [S9, S11,S12] b [S1; S2]')).toBe('a [S9][S11][S12] b [S1][S2]')
    expect(normalizeCitations('a 【S1】 b 【S2†L3-L5】 c 【S3, S4】')).toBe(
      'a [S1] b [S2] c [S3][S4]',
    )
    expect(normalizeCitations('[S10, S1] 【S12】 【S1,S10】')).toBe('[S10][S1] [S12] [S1][S10]')
    expect(checkCitations('Vale 【S1】 e [S2, S99].', ['S1', 'S2'])).toEqual({
      valid: ['S1', 'S2'],
      unknown: ['S99'],
      text: 'Vale [S1] e [S2].',
    })
    expect(renderAnswerMarkdown('Vale [S1, S2].')).toBe('Vale [S1](cite:S1)[S2](cite:S2).')
  })

  it('aceita citação com rótulo', () => {
    expect(normalizeCitations('a [Referência: S3] b [Fontes: S1, S12]')).toBe('a [S3] b [S1][S12]')
    expect(normalizeCitations('[fonte:S1] [referencias: S2;S3] [Source: S10]')).toBe(
      '[S1] [S2][S3] [S10]',
    )
    expect(checkCitations('Sim.\n\n[Referência: S3]', ['S3']).valid).toEqual(['S3'])
  })

  it('não mexe no que não é citação, nem monta imagem', () => {
    for (const text of [
      // Valor de campo no leiaute da EFD-Reinf, e não a fonte S6.
      '[6]',
      '[Referência: 6]',
      '[Referência: S0]',
      '[Tabela: S1]',
      '![Referência: S1]',
      '[S1]',
      '[S1, art. 2]',
      '[S0, S1]',
      '【nota】',
      '![S1, S2]',
      '!【S1】',
      '【S1',
    ]) {
      expect(normalizeCitations(text)).toBe(text)
    }
  })

  it('sem nenhuma válida, a lista de válidas vem vazia', () => {
    expect(checkCitations('Sem fonte.', ['S1']).valid).toEqual([])
  })

  it('vira link cite:, menos depois de !', () => {
    expect(toCitationLinks('Vale [S1].')).toBe('Vale [S1](cite:S1).')
    expect(toCitationLinks('![S1]')).toBe('![S1]')
  })

  it('renderAnswerMarkdown não deixa o link completar uma imagem', () => {
    expect(renderAnswerMarkdown('a ![[S1] b')).toBe('a  b')
    expect(renderAnswerMarkdown('<b>Vale</b> [S2].')).toBe('Vale [S2](cite:S2).')
  })
})

describe('sanitizeAnswerMarkdown', () => {
  it('remove HTML cru e imagens, mantém markdown e links', () => {
    expect(
      sanitizeAnswerMarkdown(
        'Veja <script>alert(1)</script> e ![x](https://evil.example/x.png), **negrito** [link](https://www.gov.br) e 1 < 2.',
      ),
    ).toBe('Veja alert(1) e , **negrito** [link](https://www.gov.br) e 1 < 2.')
  })

  it('remove tags com atributos e comentários', () => {
    expect(sanitizeAnswerMarkdown('<img src=x onerror=alert(1)><!-- c -->ok')).toBe('ok')
    expect(sanitizeAnswerMarkdown('<scr<b>ipt>x')).toBe('x')
    expect(sanitizeAnswerMarkdown('!![a](b)[c](d)')).toBe('')
  })

  const markup = fc.constantFrom('<', '>', 'a', '/', '!', '[', ']', '(', ')', ' ')

  test.prop([fc.string({ unit: markup, maxLength: 60 })])(
    'nunca sobra uma tag nem uma imagem',
    (text) => {
      const clean = sanitizeAnswerMarkdown(text)
      expect(clean).not.toMatch(/<\/?[A-Za-z!][^<>]*>/)
      expect(clean).not.toMatch(/!\[[^\]\n]*\]\([^)\n]*\)/)
    },
  )
})
