# quality-gates

## ADDED Requirements

### Requirement: Carga na stack de CI

Um PR que afeta `apps/api` MUST rodar o k6 `smoke` na stack descartável de `infra/ci`, e o k6 `load`
(20 usuários simultâneos) SHALL rodar toda semana e antes de um release. Os dois MUST usar LLM fake e
falhar quando um threshold for ultrapassado, e os roteiros MUST recusar endereço fora da stack.

#### Scenario: Latência acima do limite

- **WHEN** o p95 de `POST /api/v1/questions` passa do threshold no `load`
- **THEN** o job `k6` fica vermelho e o resumo mostra a métrica

#### Scenario: Endereço da Vercel

- **WHEN** `BASE_URL` é `https://tekoia.vercel.app`
- **THEN** o k6 aborta antes de qualquer request
