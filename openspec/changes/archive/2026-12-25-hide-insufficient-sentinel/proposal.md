# Proposal

## Why

Quando o modelo julga que as fontes não bastam, ele responde só `INSUFICIENTE`, e a API transforma
isso na recusa `model_insufficient`. Mas o texto já tinha saído no stream: a tela mostrava "Sem
resposta fundamentada" e, embaixo, a palavra `INSUFICIENTE` solta. Apareceu na captura do system
test do staging de 2026-12-25 (run 51878164780).

## What Changes

- O começo da resposta fica retido enquanto ainda puder ser a sentinela. Se a resposta for só ela, o
  stream traz a recusa sem nenhum texto; se não for, o texto retido sai inteiro no primeiro pedaço
  que a descarta.
- O trace do Langfuse continua com a sentinela, para a análise de qualidade.

## Capabilities

### Modified Capabilities

- `llm-provider-chain`: "Prompt e saída validada" (a sentinela não chega ao stream).

## Impact

- `apps/api/src/domain/qa/answer-output.ts` e `apps/api/src/application/use-cases/answer-pipeline.ts`.
- Sem mudança de contrato HTTP nem do web.
