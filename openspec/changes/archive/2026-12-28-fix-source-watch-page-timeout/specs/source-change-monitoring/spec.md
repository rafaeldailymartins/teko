## ADDED Requirements

### Requirement: Prazo por página monitorada

O `sources-watch` MUST desistir de uma página depois de 60 s, somando redirects e novas tentativas,
registrar em `errors` o host e o prazo e seguir para a página seguinte; o prazo somado de todas as
páginas do `corpus/watch.yaml` SHALL caber no `timeout-minutes` do job `detect` com 5 minutos de folga.

#### Scenario: Site da Economia de Goiás sem resposta

- **WHEN** o `appasp.economia.go.gov.br` aceita a conexão e não responde a nenhuma das cinco páginas dele
- **THEN** o run termina dentro do prazo do job, com um erro por página, e as páginas dos outros sites são verificadas

## MODIFIED Requirements

### Requirement: Família não verificada

Uma página que não pôde ser verificada (erro de rede, prazo esgotado, bloqueio, status inesperado ou
sinal ausente) MUST deixar a família fora do avanço de `verified_at` naquele run, e o workflow SHALL
terminar vermelho depois de marcar as demais famílias. O job `watch-errors` SHALL falhar também quando
o `detect` não termina com sucesso.

#### Scenario: WS fora do ar

- **WHEN** o WS de Tabelas Externas responde 503
- **THEN** o `verified_at` de `tabelas-go` não avança, as outras famílias avançam e o job `watch-errors` falha

#### Scenario: Job detect cancelado pelo prazo

- **WHEN** o `detect` estoura o `timeout-minutes` e fica `cancelled`
- **THEN** o job `watch-errors` falha dizendo que nenhuma fonte foi verificada
