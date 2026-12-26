## RENAMED Requirements

- FROM: `### Requirement: Páginas-esqueleto e landing estáticas`
- TO: `### Requirement: Páginas estáticas por locale`

## MODIFIED Requirements

### Requirement: Páginas estáticas por locale

Cada rota de `src/app/[locale]/` MUST só reexportar de `src/components`. As páginas chat, history,
settings, provision, compare, coverage, about, privacy, terms e sign-in SHALL existir nos dois
locales com título, descrição, canonical e hreflang. A landing SHALL ter hero com a demonstração do
chat (capability `web-landing`), "Como funciona", corpus coberto, garantias e FAQ, e SHALL NOT
chamar a API. Todo texto visível MUST vir do next-intl, com as mesmas chaves em
`en` e `pt-BR`.

#### Scenario: Export estático das páginas

- **WHEN** o build do web roda
- **THEN** `out/` tem `pt-BR/<página>/index.html` e `en/<página>/index.html` para as dez páginas,
  sem route handlers nem functions

#### Scenario: Landing sem JavaScript

- **WHEN** a landing abre com o JavaScript desligado
- **THEN** o hero, as seções e as respostas do FAQ (em `<details>`) continuam legíveis e operáveis
