# http-api

## MODIFIED Requirements

### Requirement: Rotas de eval só no CI

As rotas `/api/v1/_eval/*` MUST ser registradas só com `APP_ENV=ci`; em staging e produção SHALL
responder 404, e o boot MUST falhar se o registro for pedido fora do CI. `POST /api/v1/_eval/answer`
SHALL devolver, com a resposta ou a recusa, as evidências completas que entraram no prompt, e MAY
receber um modelo da cadeia (avaliado sozinho, sem fallback) e um texto a acrescentar à primeira
evidência (red team).

#### Scenario: Staging

- **WHEN** chega `GET /api/v1/_eval/search` com `APP_ENV=staging`
- **THEN** a API responde 404 `not_found`

#### Scenario: Evidência envenenada

- **WHEN** chega `POST /api/v1/_eval/answer` com `poisonedText` na stack de CI
- **THEN** só a primeira evidência traz o texto, no prompt e na resposta da rota

#### Scenario: Modelo fora da cadeia

- **WHEN** `model` não é de nenhum modelo da cadeia
- **THEN** nenhum modelo é chamado e a rota responde 503 `upstream_unavailable`
