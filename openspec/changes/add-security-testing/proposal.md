# Proposal

## Why

A segurança do Tekó olha o código (Semgrep, CodeQL) e as dependências declaradas. Falta olhar o que
roda: os headers e as páginas servidas, a imagem da stack e, sobretudo, a versão que ficou em produção.
Um advisory publicado depois do deploy hoje só aparece se alguém fizer outro deploy.

## What Changes

- **`dast.yml`:** ZAP baseline na stack de CI toda noite e passivo no staging toda semana, com gate por
  risco (médio ou alto reprova) e exceções com motivo; Grype na imagem da API.
- **`prod-vuln-scan` no `ops.yml`:** Grype todo dia sobre o SBOM do último deploy verde de produção,
  com `teko_prod_vuln_findings{severity}` no Grafana, que liga o alerta já existente.

## Capabilities

### Modified Capabilities

- `quality-gates`: análise dinâmica e varredura da imagem.
- `operations-monitoring`: vulnerabilidades do que está em produção.

## Impact

`dast.yml`, `ops.yml`, `infra/ci/zap`, `scripts/zap-gate.ts`, `scripts/prod-vuln-scan.ts`,
`infra/grafana`.
