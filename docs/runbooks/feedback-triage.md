# Triagem mensal do 👎

O 👎 de um usuário põe o trace na fila `teko-feedback-negativo` do Langfuse (projeto `teko-prod`). Uma
vez por mês o mantenedor esvazia a fila (ADR 0031, item 6). Sem usuários, a fila fica vazia e não há o
que fazer.

1. Langfuse → projeto `teko-prod` → Human Annotation → `teko-feedback-negativo`.
2. Para cada item, leia a pergunta, as evidências e a resposta no trace e classifique:

   | Causa                                    | O que fazer                                                                            |
   | ---------------------------------------- | -------------------------------------------------------------------------------------- |
   | a busca não trouxe o dispositivo certo   | caso novo no `holdout` do golden, com `source_quote` conferida na fonte oficial        |
   | trouxe, e a resposta citou ou leu errado | caso novo no `holdout`; se a correção for no prompt, o caso que a orienta vai ao `dev` |
   | o corpus não cobre                       | caso `unanswerable`, ou fonte nova no `corpus/watch.yaml`                              |
   | a resposta está certa                    | nada; marque como concluído                                                            |

3. Escreva a pergunta do caso com as suas palavras. **Nunca copie a do usuário:** a do trace já vem sem
   PII, mas é dele, e o golden é público.
4. Conclua o item na fila e abra um PR com os casos novos. Ele roda as evals de retrieval; as da
   resposta rodam na segunda-feira ou por dispatch do `evals.yml`.
