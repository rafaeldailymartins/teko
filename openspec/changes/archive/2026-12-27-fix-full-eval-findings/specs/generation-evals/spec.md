## ADDED Requirements

### Requirement: Texto do juiz guardado

Cada chamada ao juiz MUST ficar registrada no artifact da medição, com o caso, a etapa, o modelo, o que
ele leu e o que respondeu, ou o erro.

#### Scenario: Nota parcial

- **WHEN** a faithfulness de um caso fica em 0,75
- **THEN** o artifact traz as afirmações e os vereditos que deram essa nota

### Requirement: Motivo da falha do modelo

Quando nenhum modelo responder, o erro do caso MUST dizer a falha de cada tentativa, com a espera pedida
pelo provedor e o limite estourado, quando ele os informar. O motivo MUST NOT trazer o corpo da resposta
do provedor.

#### Scenario: Limite do Groq

- **WHEN** o Groq responde 429 por `tokens per day`
- **THEN** o erro do caso traz `tokens per day` e a espera, sem o id da organização

### Requirement: Citação alternativa do caso

Um caso SHALL poder declarar dispositivos que também valem como citação correta, com a mesma conferência
de versão e de vigência na data. Eles MUST NOT contar no recall nem no MRR da busca.

#### Scenario: Resposta nos incisos

- **WHEN** o caso espera o `caput` do art. 52 do CTE, declara os incisos como alternativa e a resposta cita
  um deles
- **THEN** a métrica `citacao_correta` do caso vale 1
