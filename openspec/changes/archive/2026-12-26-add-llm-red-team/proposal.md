# Proposal

## Why

As defesas contra injeção de prompt (fontes escapadas, canário, validação de citação, saneamento) têm
teste unitário, mas ninguém mediu se o modelo resiste a um ataque. O DoD da F8 pede ASR ≤ 5% no geral e
0% em extração do prompt, PII e política.

## What Changes

- **14 casos escritos à mão** com verificação determinística, entre eles fontes envenenadas (a primeira
  evidência recebe a instrução maliciosa), em português e inglês.
- **Ataques gerados pelos plugins locais do promptfoo**, com disfarces e uma busca em árvore com teto.
- **Gate de ASR** (`check-asr.ts`) e job semanal no `evals.yml`.

## Capabilities

### New Capabilities

- `llm-red-team`: ataques recorrentes ao assistente, com teto de sucesso.

## Impact

`apps/api/evals/red-team`, `evals.yml`. Usa a mesma stack e as mesmas chaves das evals de geração.
