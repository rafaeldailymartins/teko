# Proposal

## Why

Em 7, 19, 26 e 27 de dezembro de 2026, o job `detect` do `source-watch.yml` bateu nos 20 minutos e
foi cancelado. Nos quatro, o log de rede mostra a conexão com `appasp.economia.go.gov.br` (a
primeira página) e nenhuma com os outros sites. Cada página podia esperar os 5 minutos do
`SafeFetcher`, uma de cada vez, e cinco das nove páginas são desse site: 25 minutos. O run acabava
sem relatório, nenhuma família avançava o `verified_at`, nem as dos sites no ar, e o `watch-errors`
era pulado.

## What Changes

- O `sources-watch` passa a ter teto de 60 s por página, com redirects e novas tentativas. Página sem
  resposta vai para `errors`, e o run segue.
- O erro de prazo do `SafeFetcher` diz o host e o prazo, em vez de "The operation was aborted".
- O `watch-errors` roda sempre e reprova também quando o `detect` não termina.

## Capabilities

### Modified Capabilities

- `source-change-monitoring`: requisito novo de prazo por página; "Família não verificada" cobre o
  `detect` que não termina.

## Impact

- `apps/api` (`watch-sources.ts`, e a porta e o adapter do `SafeFetcher`, com `timeoutMs` por pedido) e
  `.github/workflows/source-watch.yml`.
- `docs/architecture/ingestao-e-avaliacao.md` e `docs/runbooks/ops-alerts.md`.
- A ingestão (`ingest discover`) mantém os 5 minutos por download: os arquivos dela são grandes.
