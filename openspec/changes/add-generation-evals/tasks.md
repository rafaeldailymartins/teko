# Tasks

## 1. API

- [x] 1.1 `ProviderRouter` e pipeline com um modelo só, sem fallback (verificar: `vitest --project unit
  provider-router`)
- [x] 1.2 `POST /api/v1/_eval/answer` com `model`, `poisonedText` e `evidence` (verificar:
      `test/integration/http/questions.test.ts`)

## 2. Evals

- [x] 2.1 Provider com ritmo e repetição, asserções determinísticas, juiz e casos sem resposta
      (verificar: `vitest --project unit evals`)
- [x] 2.2 Seção `geracao` do `thresholds.json`
- [x] 2.3 Harness conferido na stack com o LLM fake

## 3. CI

- [x] 3.1 Perfil `llm` do `up.sh`, `evals.yml` e `pr-gate.yml` (verificar: actionlint e
      `bash .github/scripts/ci-config.test.sh`)

## 4. Docs

- [x] 4.1 ADR 0020, `ingestao-e-avaliacao.md`, `ci-cd-e-ambientes.md` e `docs/status.md`
