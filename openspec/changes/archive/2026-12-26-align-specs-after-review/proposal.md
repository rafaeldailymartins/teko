# Proposal

## Why

A revisão completa do código e da documentação (2026-12-26, entre a F7 e a F8) achou comportamentos
que contrariavam a intenção das specs sem que elas os cobrissem, e textos de spec presos a fases já
concluídas ou a nomes que mudaram.

## What Changes

Comportamento corrigido, com o requisito que faltava:

- o claim do stream recusa uma segunda pergunta do mesmo usuário em paralelo;
- o número de um ato ("Ajuste SINIEF 2/2009") deixa de ser lido como data de referência;
- uma recusa no fim do stream descarta o texto sem fundamento que já tinha chegado;
- a conversa reaberta relê o histórico depois de uma pergunta nova;
- o botão de data responde à pergunta daquele pedido de esclarecimento, e não à última;
- "copiado" e "reportado" no painel de citação valem só para a citação e a resposta certas;
- cancelar a exclusão da conta apaga a palavra de confirmação;
- um `phase: redeploy` verde não conta como staging verificado para a produção.

Texto alinhado ao que o código já fazia, sem mudar comportamento: páginas com conteúdo no lugar dos
esqueletos, três conjuntos do `corpus-eval`, guarda de transferência como primeiro job da ingestão,
leituras do smoke canônico, `noDataState` das regras e nomes de arquivos, inputs e cache.

Fora de escopo: funcionalidades da F8 (`prod-vuln-scan`, k6, evals de resposta no CI).

ADRs afetadas: 0027, 0029, 0030, 0031 e 0038, sem mudança de decisão.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `question-answering`
- `validity-domain`
- `web-chat`
- `web-auth`
- `deployment`
- `web-shell`
- `ingestion-workflow`
- `operations-monitoring`
- `source-change-monitoring`
- `web-coverage`
- `corpus-ingestion`
- `hybrid-search`

## Impact

- API: `pg-question-repository.ts`, `date-mentions.ts`. Sem mudança de contrato HTTP nem de schema.
- Web: `chat-session.tsx`, `citation-panel.tsx`, `data-section.tsx`, `lib/chat/parts.ts`,
  `lib/api/queries.ts`.
- CI: `.github/scripts/staging-verified.sh`, com teste novo no `verify:ci` e no job `lint`.
