## ADDED Requirements

### Requirement: Banco que demora a acordar

O `mark-coverage` e o `coverage-age` MUST tentar mais uma vez, em cada banco, quando a conexão não
abrir em 15 s. O `mark-coverage` MUST NOT repetir a marcação por outro erro, como a conexão que cai
depois de aberta.

#### Scenario: Compute de produção suspenso

- **WHEN** a primeira conexão ao teko-prod não abre no prazo e a segunda abre
- **THEN** o `verified_at` avança em produção e o job termina verde
