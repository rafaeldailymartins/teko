# Proposal

## Why

A primeira medição completa de geração (2026-12-27) terminou nos três modelos e reprovou nos três. A
leitura caso a caso achou defeitos do Tekó, além de erros dos modelos:

- o `gpt-oss-120b` citou com rótulo (`[Referência: S3]`), e a validação recusou a resposta;
- o `gemini-3.6-flash` parou no meio de duas respostas. Uma foi entregue como completa, porque o corte no
  teto de tokens passava despercebido;
- 5 casos do `gpt-oss-120b` terminaram em 503, sem o relatório dizer por quê;
- as notas parciais do juiz não podem ser conferidas: o texto dele não fica guardado.

## What Changes

- **Citações:** o rótulo dentro do colchete (`[Referência: S1]`, `[Fontes: S1, S2]`) vale como `[S1]`.
  Número sem o `S` (`[6]`) continua fora, porque os leiautes escrevem assim os valores dos campos. O
  prompt (`answer@1.2.0`) proíbe as duas formas.
- **Resposta cortada:** a saída que bate no teto de tokens vira falha repetível (`upstream_unavailable`) e
  não vai para o cache. A resposta passa a pedir raciocínio mínimo, para sobrar teto para o texto.
- **Evals:** o texto de cada julgamento vai para `reports/juiz.jsonl`; o juiz no Gemini usa o mesmo provider
  do Groq; o 503 diz o motivo por modelo; e o caso `cte-art52-2026` aceita os incisos que respondem à
  pergunta.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `llm-provider-chain`: formatos de citação aceitos e resposta cortada.
- `generation-evals`: texto do juiz, motivo das falhas e citação alternativa.

## Impact

`apps/api` (domínio `qa`, prompt, adapter de LLM, pipeline e evals) e o `evals.yml`. O contrato da API não
muda. Os mínimos do gate não mudam.
