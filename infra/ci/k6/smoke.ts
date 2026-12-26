import { askJourney, healthCheck, summaryTo } from './journey.ts'

/**
 * k6 `smoke` (perf.yml, perfil `pr`, com `api` afetado): 2 usuários por 30 s. Pega erro de contrato e
 * regressão grosseira de latência antes do merge; a carga de verdade é o `load.ts`.
 */
export const options = {
  scenarios: {
    perguntas: { executor: 'constant-vus', vus: 2, duration: '30s', exec: 'perguntas' },
    healthz: { executor: 'constant-vus', vus: 1, duration: '30s', exec: 'healthz' },
  },
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate==0'],
    'http_req_duration{rota:pergunta}': ['p(95)<800'],
    'http_req_duration{rota:stream}': ['p(95)<1500'],
  },
}

export function perguntas(): void {
  askJourney(1)
}

export function healthz(): void {
  healthCheck()
}

export const handleSummary = summaryTo('/reports/k6-smoke')
