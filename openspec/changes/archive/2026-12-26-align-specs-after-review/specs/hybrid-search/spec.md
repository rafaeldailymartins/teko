## MODIFIED Requirements

### Requirement: Leitura resiliente à queda de conexão

As leituras idempotentes da API (busca, cobertura, dispositivos, perguntas e
histórico) MUST ser repetidas uma única vez, numa conexão
nova, quando a primeira tentativa cair com `57P01` ou `ECONNRESET` (scale-to-zero do Neon); a
conexão caída MUST NOT voltar ao pool. Escritas e transações com escrita MUST NOT ser repetidas.

#### Scenario: Neon suspendeu o compute

- **WHEN** a conexão do pool foi encerrada pelo Neon e a busca recebe `57P01`
- **THEN** a busca roda de novo numa conexão nova e devolve a evidência
