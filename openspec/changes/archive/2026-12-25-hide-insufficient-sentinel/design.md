# Design

## Decisões

1. **Na API, não no web.** Esconder o texto na tela deixaria a palavra piscar entre o último pedaço e
   a recusa, e outro cliente do stream continuaria a recebê-la.
2. **Retenção por prefixo.** O texto fica retido só enquanto for um começo possível da sentinela
   (sem diferenciar maiúsculas, com espaço nas pontas e `.` ou `!` no fim, como no
   `isInsufficient`). Uma resposta comum diverge nos primeiros caracteres, então o primeiro texto na
   tela não atrasa.
3. **O tempo até o primeiro token não muda:** ele é medido na chegada do modelo, antes da retenção.

## Fontes Context7

Nenhuma: só código do domínio, sem biblioteca nova nem API nova.
