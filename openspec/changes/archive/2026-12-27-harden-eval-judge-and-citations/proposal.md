# Proposal

## Why

A primeira medição com LLM real (2026-12-26) não terminou nos dois Gemini e reprovou o `gpt-oss-120b`:

- o juiz no Groq ficou parado até o teto do job. Depois de um 429, o provider `groq:` do promptfoo
  espera a reposição da cota **diária** (`x-ratelimit-reset-requests`), e não o `retry-after`;
- 9 de 12 respostas do `gpt-oss-120b` foram recusadas como `citation_invalid`, com a fonte certa no
  prompt. O relatório não guardava o texto, então a causa não está provada. A suspeita é o formato
  nativo de citação do modelo (`【S1】`);
- no staging, o Gemini citou em grupo (`[S9, S11, S12]`), que a validação também não reconhece.

## What Changes

- **Juiz próprio** (`evals/providers/judge.ts`): espaça as chamadas, respeita o `retry-after` e falha na
  hora quando a cota do dia acabou. Vale para a geração e para o red team gerado.
- **Citações:** `[S1, S2]`, `[S1; S2]`, `【S1】` e `【S1†…】` viram `[S1]` antes da conferência e do
  link, no stream e na resposta gravada. Fonte inexistente continua fora.
- **Relatório:** o texto da resposta recusada fica no resultado da eval (`refusedText`).
- **Workflows:** o passo de logs da stack volta a funcionar, e os ataques gerados do red team ficam na
  pasta em que o promptfoo acha o provider.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `llm-provider-chain`: formatos de citação aceitos.
- `generation-evals`: espera do juiz e texto recusado no relatório.

## Impact

`apps/api` (domínio `qa` e evals) e os workflows `evals.yml`, `perf.yml` e `e2e.yml`. O contrato da API
não muda. Docs conferidas via Context7: `/websites/promptfoo_dev` e `/websites/console_groq`.
