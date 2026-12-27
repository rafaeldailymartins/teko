# Tasks

## 1. API

- [x] 1.1 Normalizar as variações de citação no texto final e no stream (verificar: `vitest --project unit
      src/domain/qa`)

## 2. Evals

- [x] 2.1 Juiz próprio com ritmo e `retry-after` (verificar: `vitest --project unit evals`)
- [x] 2.2 `refusedText` no resultado do provider de geração
- [x] 2.3 Geração e red team gerado rodados inteiros com API e Groq simulados, com um 429 no meio

## 3. CI e docs

- [x] 3.1 Passo de logs com `BETTER_AUTH_SECRET` e caminho dos ataques gerados (verificar: actionlint e
      `bash .github/scripts/ci-config.test.sh`)
- [x] 3.2 Primeira medição registrada em `docs/evals/dod-f8-2026-12-26.md` e em `docs/status.md`
