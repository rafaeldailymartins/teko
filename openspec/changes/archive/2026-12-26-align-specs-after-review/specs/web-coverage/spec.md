## MODIFIED Requirements

### Requirement: Estados da página de cobertura

A página de cobertura MUST ter estado de carregamento, de erro e de vazio. O erro SHALL mostrar
`t(error.messageKey)` e, quando o erro for repetível, um botão que relê a cobertura; sem famílias, um
estado vazio com texto do catálogo.

#### Scenario: Erro repetível

- **WHEN** a cobertura responde 503 `service_paused` e o usuário clica em "Tentar de novo"
- **THEN** a página pede a cobertura de novo e mostra as famílias
