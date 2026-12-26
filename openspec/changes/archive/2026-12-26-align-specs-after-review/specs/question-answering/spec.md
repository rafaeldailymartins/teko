## ADDED Requirements

### Requirement: Um stream por usuário

O claim MUST recusar com 409 `stream_busy`, sem mudar a pergunta, enquanto outra pergunta do mesmo
usuário estiver em stream.

#### Scenario: Duas perguntas do mesmo usuário

- **WHEN** duas perguntas foram aceitas e o cliente abre o stream da segunda com o da primeira em andamento
- **THEN** a segunda recebe 409 `stream_busy`, continua `pending` e pode ser aberta quando a primeira terminar
