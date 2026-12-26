# Proposal

## Why

O `sql-perf` mede a busca, mas nada mede a API sob uso simultâneo: fila no pool de três conexões,
streams abertos, rotas que param de responder. O DoD da F8 pede o k6 `load` dentro dos thresholds.

## What Changes

- **k6 `smoke` e `load`** (`infra/ci/k6`): a jornada de quem pergunta (cota, pergunta, stream e
  histórico), um usuário com sessão por VU, só na stack de CI.
- **Perfil `carga` do `up.sh`:** Postgres e API, cotas abertas, LLM fake, N usuários com sessão
  (`cli seed-dev-session --count`).
- **`perf.yml`:** `smoke` no PR com `api` afetado; `load` semanal, por dispatch e antes do release.

## Capabilities

### Modified Capabilities

- `quality-gates`: carga na stack de CI.

## Impact

`infra/ci`, `perf.yml`, `apps/api/src/cli.ts` (`seed-dev-session`).
