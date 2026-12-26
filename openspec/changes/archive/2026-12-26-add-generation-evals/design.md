# Design

## Context

A stack de CI (`infra/ci`) já serve a API inteira com a fixture única. A cadeia gratuita tem cotas
apertadas: Gemini 3.5 Flash Lite com 15 pedidos por minuto e 500 por dia, Gemini 3.6 Flash com 5 e
20, e Groq `gpt-oss-120b` com 8 mil tokens por minuto e 200 mil por dia.

Context7: `/promptfoo/promptfoo` (asserções, juiz, `contextTransform`).

## Goals / Non-Goals

- Medir a resposta pelo mesmo caminho do produto (PII, busca, prompt, validação de citação).
- Nunca gastar a cota do staging nem da produção, nem esgotar a do CI sozinho.
- Fora: medir a busca (já medida pelo `retrieval`) e a clarificação (acontece antes do modelo).

## Decisions

- **HTTP na stack, não in-process.** O provider chama a rota de eval, como o usuário chamaria o
  stream. Só aceita endereço local.
- **O juiz nunca é o gerador:** Groq julga os dois Gemini; o Gemini Lite julga o Groq.
- **Faithfulness contra as fontes citadas, não contra o prompt inteiro.** É mais estrito (afirmação
  apoiada numa fonte não citada conta como não sustentada) e cabe nos 8 mil tokens por minuto do
  juiz.
- **Citação correta** exige dispositivo esperado, versão do documento e intervalo de vigência iguais
  aos do golden, e nenhuma citação fora de vigor na data.
- **Cota esgotada reprova.** O provider espaça as chamadas e repete até três vezes; depois disso o
  caso termina em erro, e erro reprova o gate.
- **Sem chaves, nada é medido e o job termina verde com aviso.** PR de fork não recebe segredos. O
  resumo diz "NADA MEDIDO", para o verde não ser lido como aprovação.
- **`resposta`, `sem_resposta` e `fatos` ficam informativas** até a primeira medição dar o piso, como
  se fez com o holdout (ADR 0031).

## Risks / Trade-offs

- Com 10 casos no juiz, um caso a mais ou a menos move a faithfulness em até 0,10. O resumo mostra o
  intervalo de confiança.
- O juiz erra: a saída completa fica 30 dias no artifact, para conferir à mão.
