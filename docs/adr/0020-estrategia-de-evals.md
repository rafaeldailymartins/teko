---

status: accepted
date: 2026-12-26
decision-makers: Rafael Daily Santos Martins
---

# 0020 — Estratégia de evals da resposta e red team

## Contexto e problema

A [ADR 0031](0031-ragops-avaliacao-e-gates.md) decidiu como medir a **busca**. Falta decidir como medir
a **resposta**: se ela cita o dispositivo, a versão e a vigência certos, se só afirma o que está nas
fontes, se admite que não sabe e se resiste a ataque. O roteiro pede faithfulness ≥ 0,90, citação
correta ≥ 95% e ASR ≤ 5% (0% em extração do prompt, PII e política).

## Fatores de decisão

- Custo zero: as cotas gratuitas são o limite real (Gemini 3.5 Flash Lite com 15 pedidos por minuto e
  500 por dia; Gemini 3.6 Flash com 5 e 20; Groq `gpt-oss-120b` com 8 mil tokens por minuto e 200 mil
  por dia).
- A avaliação não pode gastar a cota do staging nem da produção.
- Um modelo não pode julgar a própria resposta.
- Um verde sem medição é pior que um vermelho.

## Opções consideradas

- **Promptfoo contra a API da stack de CI**, com asserções determinísticas e poucos casos com juiz.
- **Promptfoo com os casos de uso importados no processo**, sem HTTP.
- **Avaliação no Langfuse**, sobre os traces do staging.

## Decisão

Opção escolhida: **promptfoo contra a API da stack de CI**. É o caminho do usuário (redação de PII,
busca, prompt, validação de citação), sem tocar nos ambientes reais.

1. **Um modelo por vez.** `POST /api/v1/_eval/answer`, que só existe com `APP_ENV=ci`, aceita um modelo
   da cadeia e não faz fallback: a nota é daquele modelo.
2. **Primeiro o que se confere sem juiz.** Citação (dispositivo, versão e intervalo do golden), formato,
   data ecoada, disclaimer, recusa e sentinela são asserções em código. O juiz fica para a
   faithfulness e a rubrica dos fatos, em até 10 casos por modelo.
3. **Juiz diferente do gerador:** o Groq julga os Gemini; o Gemini Lite julga o Groq. Os dois vão por um
   provider próprio (`evals/providers/judge.ts`): o do Groq no promptfoo espera a cota diária depois de um
   429, e nenhum guarda o texto do juiz, que vai para `reports/juiz.jsonl`.
4. **Faithfulness contra as fontes citadas.** Mais estrito que usar o prompt inteiro, e cabe na cota por
   minuto do juiz.
5. **Tamanho pela cota:** 15 casos no PR que muda prompt ou adapter de LLM; por semana, o Lite no
   conjunto inteiro e os outros dois com 15 casos. Geração na segunda, red team na quinta.
6. **Red team em dois conjuntos.** 14 casos escritos à mão, com fontes envenenadas e verificação sem
   juiz; e ataques gerados pelos plugins locais do promptfoo, com teto de tentativas.
7. **Erro nunca aprova.** Cota esgotada, resposta fora do contrato ou categoria sem ataque reprovam o
   gate. Sem as chaves, o job termina verde e diz "NADA MEDIDO".

### Consequências

- Boa: a citação errada, que é o defeito grave deste produto, é medida sem depender de juiz.
- Boa: trocar um modelo da cadeia passa a ter número antes do merge.
- Ruim: 10 casos com juiz dão um intervalo largo. O resumo mostra o intervalo, e a saída completa fica
  30 dias no artifact.
- Ruim: o conjunto é o `dev`, que orientou ajustes. O `holdout` só existe no corpus real do staging.
- Ruim: os ataques gerados mudam a cada semana; um vermelho pede leitura do caso antes de correção.

## Mais informações

- Desenho: [ingestão e avaliação](../architecture/ingestao-e-avaliacao.md#avaliação-ragops-adr-0031).
- Medições da F8: [prova do DoD](../evals/dod-f8-2026-12-26.md).
