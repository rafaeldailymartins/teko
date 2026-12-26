## MODIFIED Requirements

### Requirement: Data de referência explícita

O composer MUST mostrar um chip fixo com a data de referência ("Período de apuração: 03/2024"), com
month picker, alternância para data exata, atalhos (mês anterior, mês atual, último período fechado)
e `Alt+D`. Enquanto o usuário não mexe no chip, a pergunta SHALL ir com `source: 'default'`; período
escolhido vai como `periodo_apuracao`, data exata como `explicit`, e a escolha de um
`needs_clarification` como `clarified`.

#### Scenario: A mesma pergunta em duas datas

- **WHEN** o usuário pergunta "O que diz o art. 76, § 6º do RCTE?" em 05/2008 e depois em 01/2010
- **THEN** as duas respostas mostram datas, citações e intervalos de vigência diferentes

#### Scenario: Esclarecimento

- **WHEN** a API responde `needs_clarification` com duas datas candidatas
- **THEN** a UI mostra um botão por data, e a escolhida reenvia a pergunta daquele pedido, mesmo que haja outras depois dela, com `source: 'clarified'`

### Requirement: Conversa aberta pela URL

Abrir o chat com `c=<conversationId>` MUST reler as perguntas da conversa
(`GET /api/v1/questions?conversationId=`) e mostrar todas, em ordem; quando o `c` muda por fora da
conversa em andamento (histórico, botão voltar), o chat SHALL trocar de conversa e fechar a citação
aberta. "Nova conversa", no painel de histórico, MUST levar ao chat vazio mantendo a data escolhida. Uma
pergunta nova MUST descartar o histórico em cache da conversa, já no envio.

#### Scenario: Conversa do histórico

- **WHEN** o usuário abre uma conversa com duas perguntas pelo histórico
- **THEN** o chat mostra as duas perguntas e as duas respostas, sem a abertura

#### Scenario: Volta à conversa depois de uma pergunta nova

- **WHEN** o usuário faz mais uma pergunta, abre outra conversa e volta à primeira
- **THEN** o chat relê a conversa e mostra também a pergunta nova

## ADDED Requirements

### Requirement: Recusa sem o texto do stream

Uma recusa que chega depois do texto MUST descartar da tela o texto e as citações já recebidos: sem
citação válida, a resposta não tem fundamento.

#### Scenario: Recusa depois do texto

- **WHEN** o stream traz texto e termina com a recusa por falta de citação válida
- **THEN** a resposta mostra só o motivo da recusa, como ao reabrir a conversa

### Requirement: Avisos do painel por citação

O aviso de copiado do painel de citação MUST valer só para a citação copiada, e o de reportado SHALL
valer só para a resposta reportada.

#### Scenario: Copiar e passar para a próxima

- **WHEN** o usuário copia a citação S1 e tecla `]`
- **THEN** a S2 aparece sem o aviso de copiada
