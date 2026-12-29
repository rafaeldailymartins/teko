# Proposal

## Why

O compute do Neon às vezes demora mais que os 8 s do prazo de conexão para acordar. Em 2026-12-29, o
de produção levou 10,4 s, e a primeira chamada a `/api/v1/coverage` respondeu 500. Em 24 e
28 de dezembro, o `mark-coverage` falhou do mesmo jeito em produção, e o `verified_at` ficou em
2026-12-25: a API recusa perguntas com data posterior.

O retry das leituras não cobria o caso, porque o erro de prazo do `pg` não tem `code`.

## What Changes

- O prazo para abrir a conexão passa de 8 s para 15 s.
- As leituras da API repetem uma vez também quando a conexão não abre no prazo.
- O `mark-coverage` e o `coverage-age` tentam mais uma vez nesse caso.

## Capabilities

### Modified Capabilities

- `hybrid-search`: "Leitura resiliente à queda de conexão" cobre a conexão que não abre no prazo.
- `source-change-monitoring`: requisito novo para o banco que demora a acordar.

## Impact

- `apps/api` (`client.ts` e `pg-coverage-watch-repository.ts`).
- `docs/architecture/backend.md` e `docs/runbooks/provider-outage.md`.
- Com o banco fora do ar, uma leitura espera até 30 s pelo erro, dentro dos 120 s da Function.
