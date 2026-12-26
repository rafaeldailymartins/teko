## MODIFIED Requirements

### Requirement: Avanço diário do verified_at

O `mark-coverage` MUST, sem mudança detectada e sem erro de verificação, executar em cada banco
(teko-prod e teko-staging, role `teko_watch`) exatamente um
`UPDATE corpus.coverage SET verified_at = <data do run> WHERE verified_at < <data do run>`, com a
data do run em `America/Sao_Paulo`.

#### Scenario: Dia sem mudança

- **WHEN** nenhuma fonte mudou e todas as páginas foram verificadas em 2026-11-11
- **THEN** cada banco recebe um único `UPDATE` e toda família com `verified_at` anterior passa a 2026-11-11

#### Scenario: Banco ainda sem o schema corpus

- **WHEN** um dos bancos não tem o schema `corpus` e o `UPDATE` falha com SQLSTATE `42P01` ou `3F000`
- **THEN** o `mark-coverage` registra um aviso para esse banco, marca os demais e não reprova o job; qualquer outro erro reprova o job com a causa do Postgres no log
