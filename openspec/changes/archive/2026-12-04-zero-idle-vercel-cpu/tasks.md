# Tasks

## 1. Synthetic Monitoring

- [x] 1.1 `/healthz` de produção desligado; só a landing ligada (verificar:
  `node --test scripts/grafana-apply.test.ts`)
- [x] 1.2 Validação reprova check ligado em `/healthz` ou `/api` em qualquer frequência (verificar:
  `node scripts/grafana-apply.ts --validate` e o teste "check ligado que invoca a Function")

## 2. Deploy

- [x] 2.1 Filtro de caminhos no push em `main` do `deploy.yml` (verificar: actionlint)
- [x] 2.2 Check `deploy_push_paths` no `ci-config.test.sh`, que reprova dependência do deploy fora do
  filtro (verificar: `bash .github/scripts/ci-config.test.sh`, e o mesmo check vermelho sem o
  `scripts/smoke.ts` no filtro)

## 3. Documentos e specs

- [x] 3.1 `infra/grafana/README.md`, `observabilidade.md`, `contas-e-cotas.md`,
  `ci-cd-e-ambientes.md`, `vercel-paused.md`, `ops-alerts.md` e `docs/status.md` (verificar: revisão
  do diff)
- [x] 3.2 Deltas de `operations-monitoring` e `deployment` (verificar: `pnpm spec:validate`)
