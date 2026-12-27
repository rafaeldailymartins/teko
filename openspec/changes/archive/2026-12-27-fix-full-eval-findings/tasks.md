# Tasks

## 1. API

- [x] 1.1 Citação com rótulo e prompt `answer@1.2.0` (verificar: `vitest --project unit src/domain/qa`)
- [x] 1.2 Corte no teto de tokens vira falha na resposta e descarta a reescrita (verificar: testes do
      adapter, do `answer-pipeline` e do `query-rewriter`)
- [x] 1.3 Raciocínio mínimo na resposta

## 2. Evals

- [x] 2.1 Motivo do 503 por modelo, da API ao relatório
- [x] 2.2 Juiz do Gemini no provider próprio e texto dos julgamentos em `reports/juiz.jsonl`
- [x] 2.3 `citation_alternatives` no `cte-art52-2026`, conferido no texto oficial do CTE

## 3. Docs

- [x] 3.1 Medição completa e os três casos da busca em `docs/evals/dod-f8-2026-12-26.md`
- [x] 3.2 `docs/status.md`, ADR 0007 e ADR 0020
