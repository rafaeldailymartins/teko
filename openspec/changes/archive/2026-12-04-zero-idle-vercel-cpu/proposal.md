# Proposal

## Why

A Vercel desativou a conta Hobby em 2026-11-25 por passar das 4 h de Fluid Active CPU sem nenhum
usuário real. A mudança `reduce-api-cold-start` cortou o cold start pela metade e espaçou o
`/healthz` sintético para uma vez por hora, mas a automação continua acordando a Function sem
usuários:

- o `/healthz` de produção de hora em hora: 720 cold starts por mês, cerca de 0,5 h de CPU (um
  oitavo da cota) só com monitoramento;
- o `deploy.yml` a cada push em `main`, sem filtro: 30 deploys de 2026-11-17 a 2026-12-01,
  inclusive de commits só de CI ou de docs, cada um com smoke e system test (perguntas reais com
  streaming) no staging.

Regra do mantenedor (2026-12-04): sem usuários, a automação não pode gastar cota gratuita.

## What Changes

- **Synthetic Monitoring sem Function:** os dois `/healthz` ficam desligados. Só a landing
  (estática, servida pela CDN) roda, a cada 15 min, e dá a disponibilidade da borda e o 503 ou 402
  de pausa da conta. A validação do Grafana as code passa a reprovar qualquer check ligado em
  `/healthz` ou `/api`, em qualquer frequência. A Function viva se prova no smoke de cada deploy.
- **Deploy só quando muda o runtime:** o push em `main` ganha um filtro de caminhos (`apps/**`,
  `packages/**`, `infra/vercel/**`, o lockfile, os scripts do build e do smoke e o próprio
  pipeline). Tag `v*` ignora o filtro, e o dispatch sempre implanta. Um check do
  `ci-config.test.sh` segue workflows reutilizáveis, actions e scripts que o deploy usa e reprova
  quando um deles fica fora do filtro.

## Capabilities

### Modified Capabilities

- `operations-monitoring`: "Synthetic Monitoring sem acordar o banco" (nenhum check na Function) e
  "Alerta de check sintético falho" (cenários sobre a landing, o único check ligado).
- `deployment`: "Deploy do tarball atestado" (push em `main` só com mudança de runtime).

## Impact

- `infra/grafana/synthetic-monitoring.json`, `scripts/lib/grafana-as-code.ts`,
  `scripts/grafana-apply.test.ts`.
- `.github/workflows/deploy.yml` e `.github/scripts/ci-config.test.sh`.
- Docs: `infra/grafana/README.md`, `docs/architecture/observabilidade.md`,
  `docs/architecture/contas-e-cotas.md`, `docs/architecture/ci-cd-e-ambientes.md`,
  `docs/runbooks/vercel-paused.md`, `docs/runbooks/ops-alerts.md`, `docs/status.md`.
- O apply no Grafana sai no run do job `grafana` do `ops.yml` disparado pelo push que muda
  `infra/grafana/`.
