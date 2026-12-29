# generation-evals Specification

## Purpose

Define como o Tekó mede a resposta gerada, por modelo da cadeia de LLM: citação, vigência,
fidelidade às fontes e admissão de que não sabe, na stack de CI e com gate.

## Requirements

### Requirement: Evals de geração por modelo da cadeia

As evals de geração MUST perguntar à API da stack de CI (`APP_ENV=ci`, fixture única) com a cadeia de
LLM real e avaliar cada modelo sozinho, sem fallback. Elas SHALL usar só as chaves do environment
`evals`, e o provider MUST recusar endereço fora da máquina local. O gate SHALL exigir faithfulness
média de ao menos 0,90 e citação correta em ao menos 95% dos casos com resposta.

#### Scenario: Citação da versão errada

- **WHEN** a resposta cita o dispositivo esperado na versão 3.2.4 do Guia Prático e o caso pede a 3.1.9
- **THEN** a métrica `citacao_correta` do caso vale 0

#### Scenario: Pergunta sem resposta no corpus

- **WHEN** o caso é `unanswerable` e o modelo responde com texto em vez da sentinela
- **THEN** a métrica `sem_resposta` do caso vale 0

#### Scenario: Endereço do staging

- **WHEN** `EVAL_API_URL` aponta para `https://tekoia-staging.vercel.app`
- **THEN** o provider falha sem fazer nenhuma chamada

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

### Requirement: Falta de medição nunca aprova

Erro do provider ou métrica sem nenhum caso MUST reprovar o gate. Sem as chaves do environment
`evals`, o job SHALL terminar verde com um aviso e um resumo que dizem que nada foi medido.

#### Scenario: Cota diária esgotada

- **WHEN** o modelo responde 429 em todas as tentativas de um caso
- **THEN** o caso termina em erro e o gate reprova

#### Scenario: Repositório sem as chaves

- **WHEN** `GEMINI_API_KEY_CI` não existe
- **THEN** a stack não sobe, o job termina verde e o resumo diz "NADA MEDIDO"

### Requirement: Texto da resposta recusada no relatório

Quando a API recusar uma resposta que o modelo chegou a escrever, o resultado da eval MUST guardar o
texto, para mostrar por que ela foi recusada.

#### Scenario: Citação em formato desconhecido

- **WHEN** o modelo cita `(S1)` e a API recusa com `citation_invalid`
- **THEN** o relatório do caso traz o texto com `(S1)`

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

### Requirement: Sim ou não solto fora da faithfulness

A faithfulness MUST ler a resposta sem o "sim", "não", "yes" ou "no" que forma sozinho a primeira frase.
A rubrica dos fatos MUST ler a resposta inteira. Frase que afirma algo MUST NOT ser cortada.

#### Scenario: Resposta que começa com "Sim."

- **WHEN** a resposta é "Sim. A quantidade pode ser zero."
- **THEN** a faithfulness lê "A quantidade pode ser zero." e a rubrica dos fatos lê a resposta inteira

#### Scenario: Negação dentro da frase

- **WHEN** a resposta é "Não, o campo é obrigatório."
- **THEN** a faithfulness lê a frase inteira
