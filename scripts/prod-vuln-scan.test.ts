import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  findingPoints,
  parseExceptions,
  parseFindings,
  run,
  SEVERITIES,
  withoutExceptions,
} from './prod-vuln-scan.ts'

const NOW = new Date('2026-12-26T09:40:00.000Z')

function match(id: string, severity: string, name: string, versions: string[] = []) {
  return {
    vulnerability: { id, severity, fix: { versions, state: 'unknown' } },
    artifact: { name, version: '1.0.0' },
  }
}

const EXCEPTIONS = `
# comentário
[[IgnoredVulns]]
id = "GHSA-aaaa"
ignoreUntil = 2027-01-25
reason = "sem caminho alcançável"

[[IgnoredVulns]]
id = "GHSA-vencida"
ignoreUntil = 2026-12-25
reason = "prazo passou"

[[IgnoredVulns]]
id = "GHSA-sem-prazo"
reason = "não vale"
`

function deps(env: Record<string, string> = {}) {
  const logs: string[] = []
  const bodies: string[] = []
  return {
    logs,
    bodies,
    value: {
      env,
      now: NOW,
      log: (line: string) => {
        logs.push(line)
      },
      fetch: (async (_url: unknown, init?: RequestInit) => {
        bodies.push(String(init?.body))
        return new Response('{}')
      }) as typeof fetch,
    },
  }
}

const OTLP = {
  GRAFANA_OTLP_ENDPOINT: 'https://otlp.example/otlp',
  GRAFANA_OTLP_INSTANCE_ID: '1',
  GRAFANA_OTLP_TOKEN: 'ficticio',
}

describe('parseFindings', () => {
  it('conta uma vez o mesmo advisory no mesmo pacote e ordena pela severidade', () => {
    const findings = parseFindings({
      matches: [
        match('GHSA-b', 'Low', 'b'),
        match('GHSA-a', 'High', 'a', ['1.0.1']),
        match('GHSA-a', 'High', 'a', ['1.0.1']),
        match('GHSA-c', 'Esquisita', 'c'),
      ],
    })
    assert.deepEqual(
      findings.map(({ id, severity }) => [id, severity]),
      [
        ['GHSA-a', 'high'],
        ['GHSA-b', 'low'],
        ['GHSA-c', 'unknown'],
      ],
    )
    assert.deepEqual(findings[0]?.fixedIn, ['1.0.1'])
  })

  it('recusa relatório sem matches: nunca vira zero achado', () => {
    assert.throws(() => parseFindings({}), /matches/)
    assert.throws(() => parseFindings(null), /matches/)
  })
})

describe('exceções do osv-scanner.toml', () => {
  it('só valem com prazo e até o fim do dia do prazo', () => {
    const exceptions = parseExceptions(EXCEPTIONS)
    assert.deepEqual(
      exceptions.map(({ id }) => id),
      ['GHSA-aaaa', 'GHSA-vencida'],
    )
    const findings = parseFindings({
      matches: [match('GHSA-aaaa', 'High', 'a'), match('GHSA-vencida', 'High', 'b')],
    })
    assert.deepEqual(
      withoutExceptions(findings, exceptions, NOW).map(({ id }) => id),
      ['GHSA-vencida'],
    )
    assert.deepEqual(
      withoutExceptions(findings, exceptions, new Date('2026-12-25T23:59:00Z')).length,
      0,
    )
  })
})

describe('findingPoints', () => {
  it('manda todas as severidades, inclusive zeradas (o alerta precisa voltar a 0)', () => {
    const points = findingPoints([])
    assert.deepEqual(
      points.map(({ labels, value }) => [labels?.['severity'], value]),
      SEVERITIES.map((severity) => [severity, 0]),
    )
  })
})

describe('run', () => {
  const input = { exceptions: '', release: 'v0.1.0', dryRun: false }

  it('sem achado alto: envia, registra o sucesso e termina verde', async () => {
    const d = deps(OTLP)
    const result = await run({ ...input, report: { matches: [match('X', 'Low', 'a')] } }, d.value)
    assert.equal(result.code, 0)
    assert.match(d.bodies[0] ?? '', /teko_prod_vuln_findings/)
    assert.match(d.bodies[0] ?? '', /teko_ops_job_last_success_timestamp_seconds/)
  })

  it('high ou critical: envia as métricas e só então termina vermelho', async () => {
    const d = deps(OTLP)
    const report = { matches: [match('GHSA-x', 'Critical', 'a', ['2.0.0'])] }
    const result = await run({ ...input, report }, d.value)
    assert.equal(result.code, 1)
    assert.equal(d.bodies.length, 1)
    assert.ok(d.logs.some((line) => line.startsWith('::error title=prod-vuln-scan::1 achado')))
    assert.ok(result.summary.some((line) => line.includes('GHSA-x') && line.includes('2.0.0')))
  })

  it('sem credencial OTLP avisa e não reprova por isso', async () => {
    const d = deps()
    const result = await run({ ...input, report: { matches: [] } }, d.value)
    assert.equal(result.code, 0)
    assert.equal(d.bodies.length, 0)
    assert.ok(d.logs.some((line) => line.startsWith('::warning title=prod-vuln-scan')))
  })

  it('dry-run não envia', async () => {
    const d = deps(OTLP)
    await run({ ...input, dryRun: true, report: { matches: [] } }, d.value)
    assert.equal(d.bodies.length, 0)
  })
})
