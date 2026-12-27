## MODIFIED Requirements

### Requirement: Juiz diferente do gerador

As métricas com juiz MUST usar um modelo diferente do avaliado: o Groq quando o gerador é um Gemini e
o Gemini quando o gerador é o Groq. O juiz SHALL avaliar no máximo 10 casos por modelo. Depois de um
429, o juiz no Groq MUST esperar o `retry-after`, e SHALL falhar sem esperar quando ele passar de dois
minutos.

#### Scenario: Gerador no Groq

- **WHEN** o modelo avaliado é o `openai/gpt-oss-120b`
- **THEN** a faithfulness é julgada pelo Gemini

#### Scenario: Limite por minuto do juiz

- **WHEN** o Groq responde 429 com `retry-after: 30` e `x-ratelimit-reset-requests: 14m24s`
- **THEN** o juiz repete a chamada depois de cerca de 30 segundos

## ADDED Requirements

### Requirement: Texto da resposta recusada no relatório

Quando a API recusar uma resposta que o modelo chegou a escrever, o resultado da eval MUST guardar o
texto, para mostrar por que ela foi recusada.

#### Scenario: Citação em formato desconhecido

- **WHEN** o modelo cita `(S1)` e a API recusa com `citation_invalid`
- **THEN** o relatório do caso traz o texto com `(S1)`
