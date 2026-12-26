import { check, fail, sleep } from 'k6'
import { SharedArray } from 'k6/data'
import execution from 'k6/execution'
import http from 'k6/http'

/**
 * A jornada de quem pergunta, comum ao `smoke.ts` e ao `load.ts`: cota, pergunta, stream da
 * resposta, histórico. Roda na stack de CI no perfil `carga` (`bash infra/ci/up.sh carga`), com LLM
 * e embeddings fake: mede a API, o Postgres e o SSE, nunca um provedor. Cada VU é um usuário com
 * sessão própria, porque a API aceita um stream por usuário.
 *
 * Nunca aponte para a Vercel: cada pergunta gasta Active CPU e cota (docs/runbooks/vercel-paused.md).
 */
const BASE_URL = __ENV['BASE_URL'] ?? 'http://api:4000'
const ORIGIN = __ENV['ORIGIN'] ?? 'http://localhost:8080'
const STREAM_DONE = 'data: [DONE]'

if (
  !/^http:\/\/(?:api|caddy|localhost|127\.0\.0\.1|host\.docker\.internal)(?::\d+)?$/.test(BASE_URL)
) {
  fail(`BASE_URL fora da stack de CI: ${BASE_URL}`)
}

const cookies = new SharedArray<string>('sessoes', () => JSON.parse(open('../.load-sessions.json')))

const TOPICS = [
  { families: ['efd-icms-ipi'], text: 'Qual o tipo do campo CNPJ no registro 0000 da EFD' },
  { families: ['efd-reinf'], text: 'Qual o prazo de entrega da EFD-Reinf para o evento R-2010' },
  { families: ['rcte'], text: 'Qual a alíquota interna do ICMS em Goiás no art. 20 do RCTE' },
  { families: null, text: 'Quem está obrigado a escriturar o bloco K do inventário' },
] as const

const PERIODS = ['2025-06', '2026-01', '2026-03', '2026-09'] as const

/** UUID v4 da conversa. `Math.random` basta: é só um id de teste. */
function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  )
}

function headersOf(vu: number): Record<string, string> {
  return {
    'content-type': 'application/json',
    cookie: cookies[(vu - 1) % cookies.length] as string,
    origin: ORIGIN,
    // Um IP por VU, como usuários de verdade: a API confia no proxy da rede da stack.
    'x-forwarded-for': `10.10.${String(Math.floor(vu / 250))}.${String((vu % 250) + 1)}`,
  }
}

/** Uma volta completa. `thinkSeconds` é a pausa média entre perguntas. */
export function askJourney(thinkSeconds: number): void {
  const { idInTest: vu, iterationInScenario: iteration } = execution.vu
  const headers = headersOf(vu)
  const topic = TOPICS[(vu + iteration) % TOPICS.length] as (typeof TOPICS)[number]
  const period = PERIODS[iteration % PERIODS.length] as string

  const quota = http.get(`${BASE_URL}/api/v1/me/quota`, { headers, tags: { rota: 'cota' } })
  check(quota, { 'cota responde 200': (r) => r.status === 200 })

  // Texto único, também entre execuções na mesma stack: o cache de respostas não pode esconder a
  // busca nem o stream.
  const conversationId = uuid()
  const asked = http.post(
    `${BASE_URL}/api/v1/questions`,
    JSON.stringify({
      conversationId,
      question: `${topic.text}? (caso ${conversationId.slice(0, 8)})`,
      locale: 'pt-BR',
      periodoApuracao: period,
      source: 'periodo_apuracao',
      ...(topic.families === null ? {} : { families: topic.families }),
    }),
    { headers, tags: { rota: 'pergunta' } },
  )
  const body = asked.status === 200 ? JSON.parse(asked.body ?? '{}') : {}
  const accepted = check(asked, {
    'pergunta aceita': () => body.status === 'accepted',
  })
  if (accepted) {
    const stream = http.post(`${BASE_URL}/api/v1/questions/${body.questionId}/stream`, '{}', {
      headers,
      tags: { rota: 'stream' },
      timeout: '30s',
    })
    check(stream, {
      'stream responde 200': (r) => r.status === 200,
      'stream termina com citação e [DONE]': (r) =>
        (r.body ?? '').includes('data-citation') && (r.body ?? '').includes(STREAM_DONE),
    })
  }

  const history = http.get(`${BASE_URL}/api/v1/conversations`, {
    headers,
    tags: { rota: 'historico' },
  })
  check(history, { 'histórico responde 200': (r) => r.status === 200 })
  sleep(thinkSeconds * (0.5 + Math.random()))
}

/** Liveness sem banco, sob a mesma carga. */
export function healthCheck(): void {
  const health = http.get(`${BASE_URL}/healthz`, { tags: { rota: 'healthz' } })
  check(health, { 'healthz responde 200': (r) => r.status === 200 })
  sleep(1)
}

/** Resumo para o log e para o artifact do CI, com o que os thresholds olham. */
export function summaryTo(file: string) {
  return (data: {
    readonly metrics: Readonly<
      Record<
        string,
        {
          readonly values: Readonly<Record<string, number>>
          readonly thresholds?: Readonly<Record<string, { readonly ok: boolean }>>
        }
      >
    >
  }): Record<string, string> => {
    const lines = Object.entries(data.metrics)
      .filter(([, metric]) => metric.thresholds !== undefined)
      .map(([name, metric]) => {
        const verdicts = Object.entries(metric.thresholds ?? {})
          .map(([rule, { ok }]) => `${ok ? 'ok' : 'FALHOU'} ${rule}`)
          .join('; ')
        const values = ['rate', 'med', 'p(95)', 'max', 'count']
          .filter((key) => metric.values[key] !== undefined)
          .map((key) => `${key}=${(metric.values[key] as number).toFixed(3)}`)
          .join(' ')
        return `| \`${name}\` | ${values} | ${verdicts} |`
      })
    const table = ['| Métrica | Valores | Threshold |', '|---|---|---|', ...lines, ''].join('\n')
    return {
      stdout: `\n${table}\n`,
      [`${file}.md`]: table,
      [`${file}.json`]: JSON.stringify(data),
    }
  }
}
