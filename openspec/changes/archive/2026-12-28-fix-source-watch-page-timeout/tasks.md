# Tasks

## 1. Prazo

- [x] 1.1 Erro de prazo do `SafeFetcher` com host e prazo (verificar: `safe-fetcher.transport.test.ts`,
  com um servidor que aceita a conexão e não responde)
- [x] 1.2 60 s por página no `sources-watch` (verificar: `run-sources-watch.test.ts`, contra o
  `watch.yaml` e o workflow reais)

## 2. Workflow

- [x] 2.1 `watch-errors` reprova com o `detect` sem sucesso (verificar: `run-sources-watch.test.ts` e actionlint)

## 3. Documentos e specs

- [x] 3.1 `ingestao-e-avaliacao.md` e runbook de alertas (verificar: revisão do diff)
- [x] 3.2 Delta de `source-change-monitoring` (verificar: `pnpm spec:validate`)
