/**
 * Job `prod-vuln-scan` do `.github/workflows/ops.yml` (F8, mudança OpenSpec `add-security-testing`):
 * lê o relatório JSON do Grype sobre o SBOM do que está em produção (o `sbom.spdx.json` do último
 * deploy verde de uma tag `v*`) e empurra ao Grafana Cloud:
 *
 * | Métrica                                       | Labels     | Valor                                    |
 * | --------------------------------------------- | ---------- | ---------------------------------------- |
 * | `teko_prod_vuln_findings`                     | `severity` | achados distintos (advisory e pacote)    |
 * | `teko_ops_job_last_success_timestamp_seconds` | `ops_job`  | a varredura terminou, com ou sem achado  |
 *
 * Todas as severidades vão, inclusive as zeradas: o alerta `teko-prod-vuln-scan` precisa ver o valor
 * voltar a 0 depois da correção. Conta também o achado sem versão corrigida (o gate do deploy só olha
 * os corrigíveis): exceção se declara em `osv-scanner.toml`, com motivo e prazo, e vale aqui também.
 *
 * High ou critical deixa o job vermelho depois do envio: a política é um release patch em até 24 h
 * (docs/runbooks/ops-alerts.md#prod-vuln-scan).
 *
 * Uso: node scripts/prod-vuln-scan.ts --release <tag> [--dry-run] (lê `grype.json` na raiz; nenhum
 * caminho vem da linha de comando, `scripts/lib/cli-guards.ts`)
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { exit } from 'node:process'
import { parseArgs } from 'node:util'
import { type GaugePoint, logLine, type PublishDeps, publishPoints } from './lib/otlp-metrics.ts'
import { jobSuccessPoint } from './ops-metrics.ts'

const JOB = 'prod-vuln-scan'
const REPO_ROOT = resolve(import.meta.dirname, '..')
/** Saída do Grype, gravada pelo job `prod-vuln-scan` do ops.yml. */
const REPORT_FILE = join(REPO_ROOT, 'grype.json')

/** Severidades do Grype, da mais grave para a menos grave. */
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'negligible', 'unknown'] as const
export type Severity = (typeof SEVERITIES)[number]
const BLOCKING: ReadonlySet<Severity> = new Set(['critical', 'high'])

export interface Finding {
  readonly id: string
  readonly package: string
  readonly version: string
  readonly severity: Severity
  /** Versões corrigidas, ou vazio quando ainda não há correção. */
  readonly fixedIn: readonly string[]
}

export interface Exception {
  readonly id: string
  /** `AAAA-MM-DD`: a exceção vale até o fim deste dia (UTC). */
  readonly until: string
}

function severityOf(raw: unknown): Severity {
  const value = String(raw).toLowerCase()
  return (SEVERITIES as readonly string[]).includes(value) ? (value as Severity) : 'unknown'
}

interface GrypeReport {
  readonly matches: readonly {
    readonly vulnerability: {
      readonly id: string
      readonly severity?: string
      readonly fix?: { readonly versions?: readonly string[] | null }
    }
    readonly artifact: { readonly name: string; readonly version: string }
  }[]
}

function isReport(raw: unknown): raw is GrypeReport {
  return typeof raw === 'object' && raw !== null && Array.isArray((raw as GrypeReport).matches)
}

/** Achados distintos por advisory, pacote e versão (o mesmo pacote aparece em vários caminhos). */
export function parseFindings(raw: unknown): Finding[] {
  if (!isReport(raw)) {
    throw new TypeError('relatório do Grype sem a lista `matches`')
  }
  const found = new Map<string, Finding>()
  for (const { vulnerability, artifact } of raw.matches) {
    found.set(`${vulnerability.id} ${artifact.name}@${artifact.version}`, {
      id: vulnerability.id,
      package: artifact.name,
      version: artifact.version,
      severity: severityOf(vulnerability.severity),
      fixedIn: vulnerability.fix?.versions ?? [],
    })
  }
  return [...found.values()].sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
      a.package.localeCompare(b.package) ||
      a.id.localeCompare(b.id),
  )
}

/**
 * Exceções do `osv-scanner.toml` (blocos `[[IgnoredVulns]]` com `id` e `ignoreUntil`). Sem prazo não
 * é exceção: a política exige revisão periódica.
 */
export function parseExceptions(toml: string): Exception[] {
  return toml
    .split('[[IgnoredVulns]]')
    .slice(1)
    .flatMap((block) => {
      const id = /^id\s*=\s*"([^"]+)"/mu.exec(block)?.[1]
      const until = /^ignoreUntil\s*=\s*"?(\d{4}-\d{2}-\d{2})/mu.exec(block)?.[1]
      return id === undefined || until === undefined ? [] : [{ id, until }]
    })
}

/** Tira os achados com exceção ainda no prazo. */
export function withoutExceptions(
  findings: readonly Finding[],
  exceptions: readonly Exception[],
  now: Date,
): Finding[] {
  const today = now.toISOString().slice(0, 10)
  const active = new Set(exceptions.filter(({ until }) => until >= today).map(({ id }) => id))
  return findings.filter(({ id }) => !active.has(id))
}

export function findingPoints(findings: readonly Finding[]): GaugePoint[] {
  return SEVERITIES.map((severity) => ({
    name: 'teko_prod_vuln_findings',
    value: findings.filter((finding) => finding.severity === severity).length,
    labels: { severity },
    environment: 'production',
    description: 'Vulnerabilidades conhecidas no que está em produção, por severidade',
  }))
}

function describe(finding: Finding): string {
  const fix = finding.fixedIn.length === 0 ? 'sem correção' : finding.fixedIn.join(', ')
  return `| ${finding.severity} | ${finding.id} | ${finding.package}@${finding.version} | ${fix} |`
}

export async function run(
  input: {
    readonly report: unknown
    readonly exceptions: string
    readonly release: string
    readonly dryRun: boolean
  },
  deps: PublishDeps,
): Promise<{ code: number; summary: string[] }> {
  const findings = withoutExceptions(
    parseFindings(input.report),
    parseExceptions(input.exceptions),
    deps.now,
  )
  const blocking = findings.filter(({ severity }) => BLOCKING.has(severity))
  const points = [...findingPoints(findings), jobSuccessPoint(JOB, deps.now)]
  const published = await publishPoints(points, deps, {
    dryRun: input.dryRun,
    serviceName: 'teko-ops',
    title: JOB,
  })
  if (blocking.length > 0) {
    deps.log(
      `::error title=${JOB}::${String(blocking.length)} achado(s) high ou critical em produção ` +
        `(${input.release}): release patch em até 24 h (docs/runbooks/ops-alerts.md#prod-vuln-scan)`,
    )
  }
  return {
    code: published.ok && blocking.length === 0 ? 0 : 1,
    summary: [
      `### ${JOB} (${input.release})`,
      '',
      ...(findings.length === 0
        ? ['Nenhuma vulnerabilidade conhecida no SBOM.']
        : [
            '| Severidade | Advisory | Pacote | Corrigido em |',
            '|---|---|---|---|',
            ...findings.map(describe),
          ]),
      '',
      ...published.summary,
    ],
  }
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      release: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: true,
  })
  if (values.release === undefined) {
    console.error('uso: prod-vuln-scan.ts --release <tag> [--dry-run]')
    return 2
  }
  const { code, summary } = await run(
    {
      report: JSON.parse(readFileSync(REPORT_FILE, 'utf8')),
      exceptions: readFileSync(join(REPO_ROOT, 'osv-scanner.toml'), 'utf8'),
      release: values.release,
      dryRun: values['dry-run'],
    },
    { env: process.env, now: new Date(), fetch, log: logLine },
  )
  const text = `${summary.join('\n')}\n`
  logLine(text)
  const stepSummary = process.env['GITHUB_STEP_SUMMARY']
  if (stepSummary !== undefined && stepSummary !== '') {
    appendFileSync(stepSummary, text)
  }
  return code
}

if (import.meta.main) {
  exit(await main())
}
