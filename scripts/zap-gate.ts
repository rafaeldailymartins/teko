/**
 * Gate do ZAP baseline (`.github/workflows/dast.yml`, F8, mudança OpenSpec `add-security-testing`):
 * lê o relatório JSON do `zap-baseline.py -J` e reprova se houver alerta de risco alto ou médio sem
 * exceção em `infra/ci/zap/excecoes.json`. O código de saída do próprio script do ZAP não serve de
 * gate: ele classifica por regra (WARN ou FAIL), não por risco.
 *
 * Exceção pede o id da regra, o motivo e, se quiser, o host e o começo do caminho das URLs. Exceção
 * que não casou com nenhum alerta sai no resumo, para ser removida.
 *
 * Uso: node scripts/zap-gate.ts --target stack|staging (lê reports/zap/<alvo>.json; nenhum caminho vem
 * da linha de comando, `scripts/lib/cli-guards.ts`)
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { exit } from 'node:process'
import { parseArgs } from 'node:util'

const REPO_ROOT = resolve(import.meta.dirname, '..')
const EXCEPTIONS_FILE = join(REPO_ROOT, 'infra/ci/zap/excecoes.json')
/** Relatório de cada alvo, gravado pelo `infra/ci/zap/baseline.sh`. */
const REPORTS: ReadonlyMap<string, string> = new Map([
  ['stack', join(REPO_ROOT, 'reports/zap/stack.json')],
  ['staging', join(REPO_ROOT, 'reports/zap/staging.json')],
])

/** `riskcode` do ZAP. */
const RISK = ['informativo', 'baixo', 'médio', 'alto'] as const
const BLOCKING_RISK = 2

export interface ZapAlert {
  readonly id: string
  readonly name: string
  readonly risk: number
  readonly urls: readonly string[]
}

export interface ZapException {
  readonly rule: string
  readonly reason: string
  /** Host das URLs aceitas (o alerta segue reprovando nos outros alvos); ausente = todos. */
  readonly host?: string
  /** Começo do caminho das URLs aceitas; ausente = todas. */
  readonly pathPrefix?: string
}

interface ZapReport {
  readonly site: readonly {
    readonly alerts: readonly {
      readonly pluginid: string
      readonly alert: string
      readonly riskcode: string
      readonly instances: readonly { readonly uri: string }[]
    }[]
  }[]
}

export function parseReport(raw: unknown): ZapAlert[] {
  const sites = (raw as Partial<ZapReport> | null)?.site ?? []
  // Sem site, o ZAP não chegou ao alvo: relatório vazio nunca é aprovação.
  if (sites.length === 0) {
    throw new TypeError('relatório do ZAP sem nenhum site: o alvo não foi varrido')
  }
  return sites.flatMap((site) =>
    site.alerts.map((alert) => {
      const risk = Number(alert.riskcode)
      if (!Number.isInteger(risk) || risk < 0 || risk >= RISK.length) {
        throw new RangeError(`riskcode desconhecido na regra ${alert.pluginid}: ${alert.riskcode}`)
      }
      return {
        id: alert.pluginid,
        name: alert.alert,
        risk,
        urls: alert.instances.map(({ uri }) => uri),
      }
    }),
  )
}

export function parseExceptions(raw: unknown): ZapException[] {
  const { exceptions } = raw as { exceptions?: ZapException[] }
  if (!Array.isArray(exceptions)) {
    throw new TypeError('excecoes.json sem a lista `exceptions`')
  }
  for (const { rule, reason } of exceptions) {
    if (!/^\d+$/u.test(rule) || typeof reason !== 'string' || reason.trim().length < 20) {
      throw new TypeError(`exceção do ZAP sem regra numérica ou sem motivo: ${String(rule)}`)
    }
  }
  return exceptions
}

function covers(exception: ZapException, rule: string, url: string): boolean {
  const { host, pathname } = new URL(url)
  return (
    exception.rule === rule &&
    (exception.host === undefined || exception.host === host) &&
    (exception.pathPrefix === undefined || pathname.startsWith(exception.pathPrefix))
  )
}

export interface GateResult {
  readonly pass: boolean
  readonly summary: readonly string[]
}

export function evaluate(
  alerts: readonly ZapAlert[],
  exceptions: readonly ZapException[],
  title: string,
): GateResult {
  const used = new Set<ZapException>()
  const rows = [...alerts]
    .sort((a, b) => b.risk - a.risk || a.name.localeCompare(b.name))
    .map((alert) => {
      const open = alert.urls.filter((url) => {
        const exception = exceptions.find((item) => covers(item, alert.id, url))
        if (exception !== undefined) {
          used.add(exception)
        }
        return exception === undefined
      })
      const blocking = alert.risk >= BLOCKING_RISK
      return { alert, open, fails: blocking && (open.length > 0 || alert.urls.length === 0) }
    })
  const unused = exceptions.filter((exception) => !used.has(exception))
  const failed = rows.filter(({ fails }) => fails)
  return {
    pass: failed.length === 0,
    summary: [
      `### ${title}: ${failed.length === 0 ? 'aprovado' : 'REPROVADO'}`,
      '',
      ...(rows.length === 0
        ? ['Nenhum alerta.']
        : [
            '| Risco | Regra | Alerta | URLs | Sem exceção | |',
            '|---|---|---|---|---|---|',
            ...rows.map(
              ({ alert, open, fails }) =>
                `| ${RISK[alert.risk] ?? '?'} | ${alert.id} | ${alert.name} | ${String(alert.urls.length)} | ${String(open.length)} | ${fails ? 'falhou' : 'ok'} |`,
            ),
          ]),
      ...failed.flatMap(({ alert, open }) => [
        '',
        `**${alert.name}** (${alert.id}):`,
        ...open.slice(0, 5).map((url) => `- ${url}`),
      ]),
      ...unused.map(({ rule }) => `\nExceção sem uso neste alvo: regra ${rule}.`),
      '',
    ],
  }
}

function main(): number {
  const { values } = parseArgs({ options: { target: { type: 'string' } }, strict: true })
  const target = values.target ?? ''
  const report = REPORTS.get(target)
  if (report === undefined) {
    console.error('uso: zap-gate.ts --target stack|staging')
    return 2
  }
  const { pass, summary } = evaluate(
    parseReport(JSON.parse(readFileSync(report, 'utf8'))),
    parseExceptions(JSON.parse(readFileSync(EXCEPTIONS_FILE, 'utf8'))),
    `ZAP baseline (${target})`,
  )
  const text = `${summary.join('\n')}\n`
  console.log(text)
  const stepSummary = process.env['GITHUB_STEP_SUMMARY']
  if (stepSummary !== undefined && stepSummary !== '') {
    appendFileSync(stepSummary, text)
  }
  return pass ? 0 : 1
}

if (import.meta.main) {
  exit(main())
}
