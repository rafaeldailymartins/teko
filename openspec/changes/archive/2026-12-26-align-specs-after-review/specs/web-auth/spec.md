## MODIFIED Requirements

### Requirement: Exclusão da conta

A exclusão MUST exigir a palavra de confirmação digitada, chamar `DELETE /api/v1/me` e recarregar na
página inicial do idioma. Fechar o diálogo, também por "Cancelar", SHALL apagar a palavra digitada.

#### Scenario: Excluir sem confirmar

- **WHEN** o diálogo de exclusão está aberto e a palavra de confirmação não foi digitada
- **THEN** o botão de excluir fica desabilitado e nenhuma chamada sai

#### Scenario: Cancelar e abrir de novo

- **WHEN** o usuário digita a palavra de confirmação, cancela e abre o diálogo de novo
- **THEN** o campo está vazio e o botão de excluir, desabilitado
