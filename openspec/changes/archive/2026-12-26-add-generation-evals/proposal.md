# Proposal

## Why

As evals de retrieval medem se a busca acha o dispositivo certo, mas nada mede a resposta: se ela cita
a versão e a vigência corretas, se só afirma o que está nas fontes e se diz que não sabe quando o
corpus não responde. O DoD da F8 pede faithfulness ≥ 0,90 e citação correta ≥ 95%, por modelo da
cadeia.

## What Changes

- **Rota de eval completa:** `POST /api/v1/_eval/answer` devolve as evidências inteiras que entraram no
  prompt e aceita `model` (um modelo só da cadeia, sem fallback) e `poisonedText` (usado pelo red
  team).
- **Evals de geração** (`apps/api/evals/generation`): o conjunto dev do golden, menos os ambíguos, e
  quatro perguntas sem resposta no corpus, com asserções determinísticas e, em até 10 casos, juiz.
- **`evals.yml`:** 15 casos no PR que muda o prompt ou os adapters de LLM; os três modelos da cadeia
  toda semana.
- **Stack de CI com LLM real:** perfil `llm` do `infra/ci/up.sh`.

## Capabilities

### New Capabilities

- `generation-evals`: medição da resposta gerada, por modelo da cadeia, com gate.

### Modified Capabilities

- `http-api`: a rota de eval devolve as evidências e aceita modelo e texto envenenado.
- `quality-gates`: o `ci-gate` passa a agregar o `evals`.

## Impact

`apps/api` (rota de eval, `ProviderRouter`, pipeline), `apps/api/evals`, `infra/ci`, `evals.yml`,
`pr-gate.yml`, `affected-paths.yml`. Gasta só a cota dos projetos de CI (environment `evals`).
