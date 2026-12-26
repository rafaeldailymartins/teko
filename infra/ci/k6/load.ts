import { askJourney, healthCheck, summaryTo } from './journey.ts'

/**
 * k6 `load` (perf.yml, perfil `load`: semanal, dispatch e pré-release): sobe a 20 usuários
 * simultâneos, sustenta e desce, em cerca de 2 min. É bem acima do uso que as cotas gratuitas
 * permitem (300 perguntas por dia), numa API com os limites de uma instância Fluid (1 vCPU, 2 GB) e
 * três conexões de banco.
 */
export const options = {
  scenarios: {
    perguntas: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '20s', target: 20 },
        { duration: '80s', target: 20 },
        { duration: '10s', target: 0 },
      ],
      gracefulRampDown: '15s',
      exec: 'perguntas',
    },
    healthz: { executor: 'constant-vus', vus: 1, duration: '110s', exec: 'healthz' },
  },
  thresholds: {
    checks: ['rate>0.99'],
    http_req_failed: ['rate<0.01'],
    'http_req_duration{rota:pergunta}': ['p(95)<800'],
    'http_req_duration{rota:stream}': ['p(95)<1500'],
    'http_req_duration{rota:historico}': ['p(95)<500'],
    'http_req_duration{rota:healthz}': ['p(95)<200'],
  },
}

export function perguntas(): void {
  askJourney(2)
}

export function healthz(): void {
  healthCheck()
}

export const handleSummary = summaryTo('/reports/k6-load')
