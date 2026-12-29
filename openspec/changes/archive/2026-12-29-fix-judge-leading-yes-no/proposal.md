# Proposal

## Why

A medição curta do PR 214 (2026-12-29) reprovou em faithfulness, 0,80 para um mínimo de 0,90, com
respostas fiéis à norma. Em dois dos três casos que perderam nota, o juiz contou o "Sim." ou o "No." do
começo como uma afirmação e a marcou sem apoio nas fontes. A palavra sozinha não diz nada que uma fonte
possa sustentar. O defeito é intermitente: não aparece nas outras cinco medições com o texto do juiz
guardado.

## What Changes

- A faithfulness recebe a resposta sem o sim ou não solto do começo. "Não, o campo é obrigatório" e
  "Não pode ser zero" continuam inteiros, porque afirmam algo.
- A rubrica `fatos` continua lendo a resposta inteira, com a pergunta: é ela que confere se o sim ou não
  está certo. Ela segue informativa, como antes.
- Os mínimos do gate não mudam.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `generation-evals`: o que a faithfulness lê.

## Impact

`apps/api/evals`. Nada muda no produto nem na API. Docs conferidas via Context7:
`/promptfoo/promptfoo` (`transform` por asserção).
