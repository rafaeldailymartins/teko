# Design

## Context

As operações `start_compute` de teko-prod entre 26 e 29 de dezembro levaram de 0,4 a 1,1 s, com duas
exceções: 6,2 s em 28/12 (depois de um `timeline_unarchive` de 1,1 s) e 10,4 s em 29/12. A
documentação do Neon recomenda aumentar o prazo de conexão e tratar o prazo esgotado com novas
tentativas.

## Decisions

- **15 s de prazo.** Cobre o pior caso observado numa tentativa só, o que ajuda também as escritas da
  API, que não se repetem.
- **Erro reconhecido pela mensagem.** O `pg-pool` não põe `code` no prazo esgotado. Um teste com um
  servidor que aceita a conexão e não responde confere a mensagem real, e falha se o `pg` a mudar.
- **Pool cheio não se repete.** A espera por uma conexão livre dá outra mensagem; repetir só
  aumentaria a fila.
- **Escrita do `mark-coverage` repetida só nesse erro.** A conexão não abriu, então nenhum comando
  chegou ao banco. Uma conexão que cai no meio continua sem repetição.

## Fontes

- Context7 `/brianc/node-postgres` (`connectionTimeoutMillis` no `Pool` e no `Client`), consultado em
  2026-12-29.
- Neon, "Connection latency and timeouts" (`docs/connect/connection-latency`), consultado em 2026-12-29.
