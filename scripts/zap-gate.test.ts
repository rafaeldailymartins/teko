import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { evaluate, parseExceptions, parseReport } from './zap-gate.ts'

function report(riskcode: string, uris: string[], pluginid = '10038') {
  return {
    site: [
      {
        alerts: [{ pluginid, alert: 'Regra', riskcode, instances: uris.map((uri) => ({ uri })) }],
      },
    ],
  }
}

const REASON = 'motivo com mais de vinte caracteres'

describe('parseReport', () => {
  it('alvo não varrido é erro, nunca aprovação', () => {
    assert.throws(() => parseReport({ site: [] }), /não foi varrido/)
    assert.throws(() => parseReport(null), /não foi varrido/)
  })

  it('risco desconhecido é erro', () => {
    assert.throws(() => parseReport(report('9', ['http://a/'])), /riskcode/)
  })
})

describe('evaluate', () => {
  it('reprova risco médio e alto, aprova baixo e informativo', () => {
    for (const [risk, pass] of [
      ['0', true],
      ['1', true],
      ['2', false],
      ['3', false],
    ] as const) {
      assert.equal(evaluate(parseReport(report(risk, ['http://a/x'])), [], 't').pass, pass)
    }
  })

  it('a exceção vale só para a regra e o caminho dela', () => {
    const alerts = parseReport(report('2', ['http://a/_next/x.js', 'http://a/pt-BR/']))
    const scoped = { rule: '10038', reason: REASON, pathPrefix: '/_next/' }
    assert.equal(evaluate(alerts, [scoped], 't').pass, false)
    assert.equal(evaluate(alerts, [{ rule: '10038', reason: REASON }], 't').pass, true)
    assert.equal(evaluate(alerts, [{ rule: '1', reason: REASON }], 't').pass, false)
  })

  it('a exceção de um host não vale para outro', () => {
    const scoped = { rule: '10098', reason: REASON, host: 'staging.example' }
    const at = (uri: string) => parseReport(report('2', [uri], '10098'))
    assert.equal(evaluate(at('https://staging.example/x.js'), [scoped], 't').pass, true)
    assert.equal(evaluate(at('http://localhost:8080/api/v1/me'), [scoped], 't').pass, false)
  })

  it('aponta a exceção que não serviu para nada', () => {
    const { summary } = evaluate([], [{ rule: '777', reason: REASON }], 't')
    assert.ok(summary.some((line) => line.includes('Exceção sem uso neste alvo: regra 777')))
  })
})

describe('excecoes.json', () => {
  it('é válido', () => {
    parseExceptions(
      JSON.parse(readFileSync(new URL('../infra/ci/zap/excecoes.json', import.meta.url), 'utf8')),
    )
  })

  it('exige motivo', () => {
    assert.throws(() => parseExceptions({ exceptions: [{ rule: '1', reason: 'ok' }] }), /motivo/)
    assert.throws(() => parseExceptions({}), /exceptions/)
  })
})
