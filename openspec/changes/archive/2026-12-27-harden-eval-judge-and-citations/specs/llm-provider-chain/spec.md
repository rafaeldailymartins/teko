## ADDED Requirements

### Requirement: Formatos de citação aceitos

Citação agrupada (`[S1, S2]`) ou com os colchetes nativos do `gpt-oss` (`【S1】`) SHALL valer como
`[S1]`, uma por fonte, no stream e na resposta gravada. Fonte inexistente MUST sair do texto.

#### Scenario: Citação em formato do modelo

- **WHEN** o modelo escreve `Vale 【S1】 e [S2, S99].` e o prompt tem só `S1` e `S2`
- **THEN** a resposta traz os links de `S1` e `S2`, e `S99` não aparece
