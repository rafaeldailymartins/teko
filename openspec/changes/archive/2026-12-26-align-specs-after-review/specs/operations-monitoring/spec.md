## MODIFIED Requirements

### Requirement: Grafana as code validado offline

Dashboards, regras de alerta, contact point, pasta e checks do Synthetic Monitoring MUST viver em
`infra/grafana/` como JSON versionado, e `scripts/grafana-apply.ts --validate` SHALL validá-los sem
rede nem credencial (UIDs, métricas do contrato, runbook de cada alerta, nenhum e-mail e a cota do
Synthetic Monitoring), no CI de todo PR com código. A cota MUST contar só os checks ligados: check
com `enabled: false` não roda e conta 0 execução.

#### Scenario: Alerta sem runbook

- **WHEN** uma regra de `infra/grafana/alerts.json` não traz `runbook` ou aponta para um arquivo fora de `docs/runbooks/`
- **THEN** a validação falha nomeando a regra

#### Scenario: Checks acima da cota gratuita

- **WHEN** a soma de execuções mensais dos checks ligados (sondas × 43.200 / frequência em minutos) passa de 50% das 100 mil do Free
- **THEN** a validação falha com a conta

#### Scenario: Check desligado fora da conta

- **WHEN** um check tem `enabled: false`
- **THEN** ele conta 0 execução na validação e no resumo do apply, e o apply o cria ou atualiza desligado

### Requirement: Apply só pelo tronco, com dry-run

O job `grafana` do `.github/workflows/ops.yml` MUST rodar só em `refs/heads/main`, no environment
`ops`, e SHALL aplicar o Grafana as code pela API HTTP do Grafana e do Synthetic Monitoring no cron
diário, no push que muda `infra/grafana/` e no `workflow_dispatch`; com `dry_run`, o job MUST só
ler o estado real e imprimir o plano, sem escrever.

#### Scenario: Dispatch em dry-run

- **WHEN** o mantenedor dispara o `ops.yml` com `dry_run: true`
- **THEN** o job lista o que criaria ou atualizaria e nenhum recurso do Grafana muda

#### Scenario: Environment ops ainda vazio

- **WHEN** o `GRAFANA_SA_TOKEN` não existe no environment `ops`
- **THEN** o job valida os arquivos, avisa no resumo que o apply foi pulado e termina verde

### Requirement: Alertas por e-mail com runbook

As regras MUST cobrir os alertas da seção "Alertas por e-mail" de
`docs/architecture/observabilidade.md`, cada uma com a anotação `runbook_url`, e SHALL notificar o
contact point `teko-email`, cujos endereços vêm do segredo `GRAFANA_ALERT_EMAILS` no apply. Toda
regra MUST ficar com `noDataState: OK`: falta de dado é falta de tráfego ou fonte ausente, não
alerta.

#### Scenario: Taxa de 5xx

- **WHEN** mais de 2% das requisições da API num ambiente terminam em 5xx numa janela de 10 min
- **THEN** o alerta `teko-api-5xx` dispara com o link de `docs/runbooks/provider-outage.md`

#### Scenario: Fonte ausente

- **WHEN** `teko_prod_vuln_findings` ainda não existe no Mimir
- **THEN** o `teko-prod-vuln-scan` fica em `Normal`, sem e-mail

### Requirement: Idade do verified_at pela CLI

A CLI da API MUST oferecer `coverage-age`, que lê `family` e `verified_at` de `corpus.coverage` nos
dois bancos com o role `teko_watch` e imprime um JSON de uma linha; banco sem o schema `corpus`
SHALL aparecer sem famílias e com aviso, sem reprovar o comando.

#### Scenario: Banco sem corpus

- **WHEN** um banco não tem o schema `corpus`
- **THEN** a saída traz esse banco com `families: []` e o comando termina com 0
