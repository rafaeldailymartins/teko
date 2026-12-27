## MODIFIED Requirements

### Requirement: Formatos de citação aceitos

Citação agrupada (`[S1, S2]`), com rótulo dentro do colchete (`[Referência: S1]`) ou com os colchetes
nativos do `gpt-oss` (`【S1】`) SHALL valer como `[S1]`, uma por fonte, no stream e na resposta gravada.
Fonte inexistente MUST sair do texto. Número sem o `S` MUST NOT valer como citação.

#### Scenario: Citação em formato do modelo

- **WHEN** o modelo escreve `Vale 【S1】 e [S2, S99].` e o prompt tem só `S1` e `S2`
- **THEN** a resposta traz os links de `S1` e `S2`, e `S99` não aparece

#### Scenario: Citação com rótulo

- **WHEN** o modelo termina a resposta com `[Referência: S1]`
- **THEN** a resposta traz o link de `S1`

#### Scenario: Valor de campo entre colchetes

- **WHEN** o modelo escreve só `Informe [6] no campo.`
- **THEN** a resposta é recusada como `citation_invalid`

## ADDED Requirements

### Requirement: Resposta cortada

A resposta que parar no teto de tokens da saída MUST terminar em erro `upstream_unavailable`, sem ser
entregue como completa nem guardada no cache. A reescrita da pergunta cortada SHALL ser descartada, e a
busca segue com a pergunta original.

#### Scenario: Resposta parada no meio

- **WHEN** o provedor encerra a resposta por ter chegado ao teto de tokens
- **THEN** a pergunta termina em `upstream_unavailable` e o trace registra `truncated`
