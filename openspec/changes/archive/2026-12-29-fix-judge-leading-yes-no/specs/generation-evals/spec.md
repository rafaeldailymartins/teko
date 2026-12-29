# Delta: generation-evals

## ADDED Requirements

### Requirement: Sim ou não solto fora da faithfulness

A faithfulness MUST ler a resposta sem o "sim", "não", "yes" ou "no" que forma sozinho a primeira frase.
A rubrica dos fatos MUST ler a resposta inteira. Frase que afirma algo MUST NOT ser cortada.

#### Scenario: Resposta que começa com "Sim."

- **WHEN** a resposta é "Sim. A quantidade pode ser zero."
- **THEN** a faithfulness lê "A quantidade pode ser zero." e a rubrica dos fatos lê a resposta inteira

#### Scenario: Negação dentro da frase

- **WHEN** a resposta é "Não, o campo é obrigatório."
- **THEN** a faithfulness lê a frase inteira
