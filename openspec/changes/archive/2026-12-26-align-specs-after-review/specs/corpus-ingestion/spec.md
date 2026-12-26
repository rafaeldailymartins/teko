## MODIFIED Requirements

### Requirement: Exceção http para fontes fixadas

Como exceção ao https do download seguro, uma fonte habilitada MAY usar `http://` só num host da
lista de exceção do manifesto (hoje `sped.rfb.gov.br`) e só no modo `pinned`, com sha256. O
`SafeFetcher` SHALL aceitar http, na porta 80, só nos hosts que o `ingest` lhe passa como exceção,
com as demais defesas do download seguro; o `sources-watch` MUST NOT receber exceção.

#### Scenario: Fonte http fora da exceção

- **WHEN** uma fonte habilitada aponta para `http://www.gov.br/...`, ou para `http://sped.rfb.gov.br/...` no modo `live`
- **THEN** a CLI recusa o manifesto antes de qualquer download

#### Scenario: Redirect para http de outro host

- **WHEN** o download de `http://sped.rfb.gov.br/` responde 302 para `http://www.gov.br/x`
- **THEN** a requisição é recusada com `BlockedRequestError`, porque o destino não tem exceção http

#### Scenario: Arquivo trocado no caminho

- **WHEN** o arquivo baixado em http tem sha256 diferente do pin
- **THEN** o `discover` registra `PinMismatchError` para a fonte e nada é gravado no BlobStore
