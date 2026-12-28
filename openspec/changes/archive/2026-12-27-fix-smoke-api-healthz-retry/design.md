# Design

## Context

Depois do "Success" do `vercel promote`, a troca do domínio não é atômica para quem faz requests: o
spike F1 (b) já tinha visto uma request cair na deployment anterior, e o run 52200580122 mostrou uma
resposta antiga depois de uma nova.

## Decisions

- **Repetir pelo `gitSha`, não por falha.** Só um 200 com outro `gitSha` repete. Status errado, `env`
  trocado ou `cache-control` errado com o sha certo reprovam na primeira, como antes.
- **Só as duas checagens de saúde.** São as únicas cuja resposta diz de qual deployment veio. Nas
  outras não há como separar "deployment anterior" de "defeito", e uma repetição esconderia defeitos.
- **Sem espera fixa depois do promote.** Atrasaria todo deploy e continuaria sem garantia.

## Fontes (Context7)

- `/websites/vercel` (`vercel promote`: a troca dos domínios roda num job em segundo plano),
  consultado em 2026-12-27. A documentação consultada não promete um prazo de propagação; a resposta
  antiga depois do "Success" foi observada no run.
