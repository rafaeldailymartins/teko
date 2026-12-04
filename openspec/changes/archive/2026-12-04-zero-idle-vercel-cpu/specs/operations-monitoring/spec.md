## MODIFIED Requirements

### Requirement: Synthetic Monitoring sem acordar o banco

O Synthetic Monitoring MUST checar a landing de produção a cada 15 min, e nenhum check ligado MUST
invocar a Function (`/healthz` ou `/api`): sem usuários, a automação não gasta Fluid Active CPU. O
`GET /healthz` SHALL responder sem tocar o banco nem dependência externa, e a Function viva SHALL
se provar no smoke de cada deploy. Um `503` ou um `402` de qualquer check `teko-*` MUST disparar o
alerta de projeto pausado.

#### Scenario: Ping de saúde

- **WHEN** o smoke do deploy chama `GET /healthz` com o Neon suspenso
- **THEN** a API responde 200 sem abrir conexão com o banco

#### Scenario: Projeto pausado

- **WHEN** a landing de produção recebe 503
- **THEN** o alerta `teko-deployment-paused` dispara com o link de `vercel-paused.md`

#### Scenario: Conta Hobby desativada pela Vercel

- **WHEN** a landing de produção recebe 402 com `X-Vercel-Error: DEPLOYMENT_DISABLED`
- **THEN** o alerta `teko-deployment-paused` dispara com o link de `vercel-paused.md`

#### Scenario: Check que invoca a Function com intervalo curto

- **WHEN** um check ligado de `infra/grafana/synthetic-monitoring.json` aponta para `/healthz` ou para um caminho de `/api`, mesmo de hora em hora
- **THEN** `scripts/grafana-apply.ts --validate` falha nomeando o check e as invocações por dia

#### Scenario: Landing de produção antes da F7

- **WHEN** o web de produção ainda não foi publicado e `https://tekoia.vercel.app/pt-BR/` responde 404
- **THEN** o `teko-landing-production` está com `enabled: false`, não executa nem gasta cota, e nenhum alerta dispara por ele

### Requirement: Alerta de check sintético falho

O alerta crítico `teko-synthetic-failed` MUST disparar quando um check `teko-*` não tem nenhuma
execução com sucesso (`probe_success`) em 65 minutos, com o link de
`ops-alerts.md#check-sintetico-falhando`, e SHALL cobrir qualquer falha da sonda (timeout, rede,
TLS, status ou corpo), não só o 503. A janela de cada alerta do Synthetic Monitoring MUST passar da
frequência do check ligado mais lento, e a validação do Grafana as code SHALL reprovar uma janela
menor.

#### Scenario: API caída com timeout

- **WHEN** a Vercel cai inteira, a borda e a Function, e todas as execuções do `teko-landing-production` nos últimos 65 min terminam em timeout
- **THEN** o alerta `teko-synthetic-failed` dispara para esse check, com o link do runbook

#### Scenario: Uma execução boa na janela

- **WHEN** três execuções do `teko-landing-production` falham com 500 e a quarta, na mesma janela de 65 min, responde 200 com `Tekó`
- **THEN** o alerta `teko-synthetic-failed` não dispara

#### Scenario: Projeto pausado por mais de 20 min

- **WHEN** a landing de produção responde 503 em todas as execuções por 20 min
- **THEN** o `teko-deployment-paused` dispara na primeira execução com 503, e o `teko-synthetic-failed` ainda não dispara (a janela dele é de 65 min)

#### Scenario: Projeto pausado por mais de 65 min

- **WHEN** a landing de produção responde 503 em todas as execuções por 65 min
- **THEN** o `teko-deployment-paused` dispara na primeira execução com 503 e o `teko-synthetic-failed` dispara depois de 65 min, os dois para o mesmo check

#### Scenario: Janela menor que a frequência

- **WHEN** uma regra `source: synthetic` olha `[10m]` e o check ligado mais lento roda a cada 15 min
- **THEN** `scripts/grafana-apply.ts --validate` falha nomeando a regra e o check
