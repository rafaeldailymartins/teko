# Design

## Context

Medição: run 52154245760, na `main` em `2482040`. Tabela e casos em `docs/evals/dod-f8-2026-12-26.md`.

## Decisions

- **`[6]` não vira citação.** Os leiautes da EFD-Reinf usam `[1]`, `[2]` como valores de campo. Aceitar o
  número sozinho criaria citações falsas, que são o defeito mais grave deste produto.
- **Corte é falha, não resposta parcial.** O stream já saiu quando o corte aparece, então não há troca de
  modelo (o fallback só existe antes do primeiro token). O usuário recebe o erro repetível que já existe.
- **Raciocínio `minimal` na resposta, com o teto em 1.200 tokens.** Os tokens de raciocínio contam no teto. O
  padrão do Gemini 3.6 Flash é `medium`; o do 3.5 Flash Lite já é `minimal`, então o modelo principal não
  muda. A causa do corte é inferida: o relatório não trazia o `finishReason`. O efeito na qualidade do Flash e
  do `gpt-oss-120b` ainda não foi medido.
- **Motivo da falha só na rota de eval.** O `detail` com o erro de cada modelo sai do `createEvalAnswer`, que só
  existe com `APP_ENV=ci`. Do corpo do 429 sai apenas o nome do limite, porque ele também traz o id da
  organização.
- **Um provider de juiz para os dois modelos.** O Gemini fala o `chat/completions` da OpenAI, então o ritmo, a
  repetição e o registro são os mesmos.
- **`citation_alternatives` no golden**, fora do recall e do MRR: a busca continua cobrada pelo dispositivo
  principal. Versão e vigência na data continuam conferidas.

## Docs conferidas via Context7

`/websites/aistudio_google` (raciocínio padrão por modelo e endpoint compatível com a OpenAI) e
`/websites/ai-sdk_dev` (`finishReason` `length`).
