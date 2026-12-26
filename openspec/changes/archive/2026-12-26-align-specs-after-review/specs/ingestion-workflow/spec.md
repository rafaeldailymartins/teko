## RENAMED Requirements

- FROM: `### Requirement: Avaliação do corpus em dois conjuntos`
- TO: `### Requirement: Avaliação do corpus em três conjuntos`

## MODIFIED Requirements

### Requirement: Ingestão só no staging

O `ingest.yml` MUST aceitar só `target=staging` (dispatch e `workflow_call`) e SHALL falhar
antes de baixar qualquer fonte se faltar a variável `NEON_STAGING_PROJECT_ID` do environment
`staging` (no `neon-transfer`; com `allow_high_transfer`, no `discover`) ou se o `BLOB_STORE`
declarado no workflow não for `github-releases` (no `discover`).

#### Scenario: Variável ausente

- **WHEN** o environment `staging` não tem `NEON_STAGING_PROJECT_ID`
- **THEN** o job `neon-transfer` falha com `::error` que nomeia a variável, e o `discover` não roda

#### Scenario: Produção pedida

- **WHEN** o workflow é chamado com `target=production`
- **THEN** o job `discover` falha e nenhuma fonte é baixada

### Requirement: Extração sem segredos

O job `extract` MUST rodar um item da matriz por job, em `ubuntu-24.04`, com
`timeout-minutes: 330`, sem environment e sem ler segredos, e SHALL usar só os modelos do cache
`docling-<hash do uv.lock>-layout-tableformer` (rede do Hugging Face fora da allowlist).

#### Scenario: Matriz fora do contrato

- **WHEN** o `extract-matrix.json` traz um caminho com `..` ou mais de 256 itens
- **THEN** o `discover` falha e nenhum job de extração é criado

### Requirement: Resultado do corpus-eval no PR do lock

O commit do PR do lock MUST levar, ao lado do lock, o registro do `corpus-eval`
(`corpus/corpus.eval.json`), com a mesma `corpus_version` do lock, e o corpo do PR SHALL trazer a
`corpus_version` e as métricas dos conjuntos dev, holdout e ajuste com o intervalo de confiança.

#### Scenario: Versões diferentes

- **WHEN** o lock traz a corpus_version 12 e o `corpus-eval` avaliou a 13
- **THEN** o `lock-pr` falha sem abrir PR

### Requirement: Avaliação do corpus em três conjuntos

O `corpus-eval` MUST rodar as retrieval evals contra o staging nos conjuntos dev (`golden.yaml`),
holdout (`holdout.yaml`) e ajuste (`ajuste.yaml`) e SHALL aplicar os limites `retrieval-corpus` ao
dev, `retrieval-holdout` ao holdout e `retrieval-ajuste` ao ajuste, com o intervalo de confiança de 95% de cada métrica no resumo. O
holdout MUST NOT entrar nas retrieval evals da fixture do PR.

#### Scenario: Holdout reprovado

- **WHEN** um caso de recusa do holdout não é recusado
- **THEN** o `corpus-eval` falha e o PR do lock não é aberto

#### Scenario: Métrica informativa

- **WHEN** o MRR do holdout fica abaixo da meta de 0,70
- **THEN** o resumo mostra a meta não alcançada e o gate não reprova por isso
