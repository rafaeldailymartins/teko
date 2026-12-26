## MODIFIED Requirements

### Requirement: Precedência da data de referência

A API MUST resolver a data de referência nesta ordem: escolha explícita do usuário (`explicit`,
`periodo_apuracao` ou `clarified`), data única citada no texto (`question_text`) e, por fim,
`default`, o dia 1 do mês anterior a hoje calculado em `America/Sao_Paulo`. Um período de
apuração `AAAA-MM` SHALL resolver para o dia 1 do mês. O número de um ato normativo (`N/AAAA` depois
do nome do ato ou de "nº") MUST NOT contar como data citada.

#### Scenario: Sem escolha nem data no texto

- **WHEN** o relógio marca 2026-11-10 e a pergunta chega com `source: 'default'` e sem data no texto
- **THEN** a data resolvida é 2026-10-01 com origem `default`

#### Scenario: Data única no texto

- **WHEN** a pergunta com `source: 'default'` diz "em maio de 2006, qual era o valor mínimo?"
- **THEN** a data resolvida é 2006-05-01 com origem `question_text`

#### Scenario: Número de ato no texto

- **WHEN** o relógio marca 2026-11-10 e a pergunta com `source: 'default'` diz "o que diz o Ajuste SINIEF 2/2009?"
- **THEN** a data resolvida é 2026-10-01 com origem `default`, e não 2009-02-01

#### Scenario: Período de apuração explícito

- **WHEN** o cliente envia `periodoApuracao: '2004-03'` com `source: 'periodo_apuracao'`
- **THEN** a data resolvida é 2004-03-01 com origem `periodo_apuracao`
