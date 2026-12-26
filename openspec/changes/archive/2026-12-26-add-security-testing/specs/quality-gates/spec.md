# quality-gates

## ADDED Requirements

### Requirement: Análise dinâmica com o ZAP

O ZAP baseline MUST rodar toda noite contra a stack de CI e, uma vez por semana e só de forma passiva,
contra o staging, sem chamar a API dele. O job SHALL falhar com qualquer alerta de risco médio ou alto
sem exceção registrada em `infra/ci/zap/excecoes.json`, e toda exceção MUST trazer a regra e o motivo.

#### Scenario: Header de segurança removido

- **WHEN** o site da stack deixa de mandar a CSP
- **THEN** o ZAP registra um alerta de risco médio e o job fica vermelho

#### Scenario: Alvo fora do ar

- **WHEN** o relatório não traz nenhum site
- **THEN** o job falha, sem contar como aprovado

### Requirement: Imagem da API sem vulnerabilidade alta

A imagem da API da stack de CI MUST ser varrida pelo Grype no mesmo job, que SHALL falhar com
vulnerabilidade high ou critical.

#### Scenario: Imagem base com CVE critical

- **WHEN** o Grype acha uma vulnerabilidade critical na imagem `teko-api:ci`
- **THEN** o job fica vermelho
