# Design

## Context

Duração do passo "Verificar as fontes" em 40 runs (2026-11-18 a 2026-12-27): 14 a 37 s nos dias
normais, 84 a 89 s nos dias em que o www.gov.br devolvia `ECONNRESET`, 316 s em um dia (o que
combina com uma página parada por 5 minutos) e cerca de 1.170 s nos quatro cancelados.

## Decisions

- **60 s por página.** É mais que o run inteiro num dia normal. Com as nove páginas sem resposta, são
  9 minutos, dentro dos 20 do job. Um teste lê o `watch.yaml` e o `timeout-minutes` do workflow e
  falha se páginas novas gastarem a folga de 5 minutos.
- **Sem pular o resto do site depois da primeira falha.** Uma falha isolada não prova que o site
  caiu, e o teto já limita o custo a 5 minutos nesse caso.
- **Sem novas tentativas para o prazo esgotado.** O teto vale para o conjunto das tentativas; o run do
  dia seguinte verifica de novo, e o alerta de cobertura dispara depois de 3 dias.
- **`watch-errors` com `always()`.** O GitHub marca como `cancelled` o job que estoura o prazo, e o run
  ficava "cancelado", sem falha.

## Fontes (Context7)

- `/websites/nodejs_latest-v24_x_api` (`AbortSignal.timeout` e o erro do `signal` no `http.request`:
  "The operation was aborted", com `cause`), consultado em 2026-12-28.
