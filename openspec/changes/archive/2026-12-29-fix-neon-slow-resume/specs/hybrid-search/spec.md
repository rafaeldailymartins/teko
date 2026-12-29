## MODIFIED Requirements

### Requirement: Leitura resiliente à queda de conexão

As leituras idempotentes da API (busca, cobertura, dispositivos, perguntas e
histórico) MUST ser repetidas uma única vez, numa conexão
nova, quando a primeira tentativa cair com `57P01` ou `ECONNRESET` (scale-to-zero do Neon) ou quando
a conexão nova não abrir em 15 s; a conexão caída MUST NOT voltar ao pool. Escritas e transações com
escrita da API MUST NOT ser repetidas.

#### Scenario: Neon suspendeu o compute

- **WHEN** a conexão do pool foi encerrada pelo Neon e a busca recebe `57P01`
- **THEN** a busca roda de novo numa conexão nova e devolve a evidência

#### Scenario: Compute demora a acordar

- **WHEN** a conexão nova não abre em 15 s
- **THEN** a leitura tenta mais uma vez e, se a segunda também não abrir, devolve o erro

#### Scenario: Pool cheio

- **WHEN** a leitura espera 15 s por uma conexão livre do pool
- **THEN** ela falha sem repetição
