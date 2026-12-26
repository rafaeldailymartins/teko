# quality-gates Specification

## Purpose

Define as verificações automáticas que toda mudança do Tekó passa antes de chegar a `main`,
com feedback local antecipado e um único check agregador obrigatório no PR.

## Requirements

### Requirement: Check agregador único

Todo PR para `main` MUST ser aprovado pelo check `ci-gate`, que SHALL falhar quando
qualquer job agregado (`affected`, `ci`, `security`, `perf`, `e2e`, `evals`) falhar ou for cancelado,
e SHALL rodar com `!cancelled()`, nunca com `always()`. Só `perf`, `e2e` e `evals`, que pulam inteiros
sem o escopo deles, MAY terminar como `skipped`. A análise do SonarQube Cloud MUST NOT fazer parte do
`ci-gate`: ela é só informativa.

#### Scenario: Job de lint falha

- **WHEN** o job `lint` do `ci.yml` falha num PR
- **THEN** o `ci-gate` fica vermelho e o PR não pode ser mesclado

#### Scenario: Pacote não afetado

- **WHEN** um PR altera só `apps/web`
- **THEN** os passos da API são pulados dentro dos jobs e o `ci-gate` continua verde se o resto passar

#### Scenario: Quality gate do Sonar reprovado

- **WHEN** o quality gate do SonarQube Cloud reprova o código novo de um PR com os demais jobs verdes
- **THEN** o `ci-gate` fica verde e o resultado do Sonar aparece só na decoração do PR

#### Scenario: Run cancelado por push novo

- **WHEN** um push novo no PR cancela o run anterior do `pr-gate.yml`
- **THEN** o `ci-gate` do run cancelado não roda, e vale o do run novo

#### Scenario: E2E reprovado

- **WHEN** uma jornada do Playwright falha na stack de CI num PR que altera `apps/api`
- **THEN** o job `e2e` fica vermelho e o `ci-gate` também

#### Scenario: Prompt alterado

- **WHEN** um PR do próprio repositório altera `apps/api/src/application/prompts`
- **THEN** o job `evals` roda 15 casos com o primeiro modelo da cadeia, e o `ci-gate` depende dele

### Requirement: Mensagens de commit convencionais

Todo título de PR, que vira a mensagem do squash, MUST seguir Conventional Commits com um tipo e um
escopo da lista única `.github/commit-types.json`, conferida pelo check `pr-title`.

#### Scenario: Escopo desconhecido

- **WHEN** um PR tem o título `feat(frontend): nova tela`
- **THEN** o check `pr-title` falha porque `frontend` não está em `.github/commit-types.json`

#### Scenario: Título de PR inválido

- **WHEN** um PR tem o título "ajustes"
- **THEN** o check `pr-title` falha

### Requirement: Lint e formatação sem avisos

O código MUST passar no Biome sem erros nem avisos (`biome ci --error-on-warnings`).

#### Scenario: Aviso de lint

- **WHEN** um arquivo alterado gera um aviso do Biome
- **THEN** o `pnpm lint` termina com código diferente de 0 localmente e no CI

### Requirement: Especificações válidas

As mudanças e specs do OpenSpec MUST passar em `openspec validate --all --strict --no-interactive`.

#### Scenario: Requisito sem cenário

- **WHEN** um delta traz um requisito sem `#### Scenario:`
- **THEN** o hook de pre-commit e o job `lint` do CI falham

### Requirement: Segredos bloqueados

Um commit ou PR que contenha um segredo MUST ser bloqueado pelo gitleaks antes do merge.

#### Scenario: Chave de API commitada

- **WHEN** um PR adiciona um arquivo com uma chave de API real
- **THEN** o job `gitleaks` do `security.yml` falha e o `ci-gate` fica vermelho

### Requirement: Dependências vulneráveis bloqueadas

Um PR MUST falhar quando introduzir dependência de runtime com vulnerabilidade conhecida de
qualquer severidade ou licença fora da allowlist. Vulnerabilidades novas em dependências que o PR
não introduziu MUST NOT reprovar o PR: o `pnpm audit --prod --audit-level low` e o osv-scanner (sobre
os lockfiles npm e Python) SHALL rodar em push
para `main`, todo dia e antes dos deploys.

#### Scenario: Dependência com CVE

- **WHEN** um PR adiciona uma dependência de produção com CVE de severidade baixa
- **THEN** o `dependency-review` falha e o `ci-gate` fica vermelho

#### Scenario: Advisory novo sem relação com o PR

- **WHEN** sai um advisory para uma dependência que já estava em `main` e um PR só de documentação está aberto
- **THEN** o PR continua verde, e o `audit.yml` agendado ou o próximo push em `main` fica vermelho

### Requirement: Tempo de CI

O caminho crítico do `ci-gate` SHALL terminar em até 8 minutos num PR típico com cache aquecido.

#### Scenario: PR típico

- **WHEN** um PR altera um pacote e o cache do Turborepo está aquecido
- **THEN** o `ci-gate` conclui em até 8 minutos

### Requirement: Migrações expand/contract

Todo PR que adiciona migração MUST passar pelo `migration-guard`, que SHALL reprovar DROP ou
RENAME sem o label `contract`, `CREATE INDEX CONCURRENTLY` e qualquer alteração ou remoção de
migração já existente na base.

#### Scenario: DROP sem o label

- **WHEN** um PR adiciona uma migração com `ALTER TABLE ... DROP COLUMN` e não tem o label `contract`
- **THEN** o job `migration-guard` falha e o `ci-gate` fica vermelho

#### Scenario: Migração publicada alterada

- **WHEN** um PR edita uma migração que já está em `main`
- **THEN** o job `migration-guard` falha, mesmo com o label `contract`

### Requirement: Mutação noturna

O `mutation.yml` MUST rodar o Stryker de todos os pacotes toda noite em `main`, SHALL pular a
rodada quando não houver commit novo desde o último run verde, e SHALL falhar se o score de
`apps/api` (domain e application) ou de `packages/shared` ficar abaixo de 70. Nenhum workflow de PR
MUST chamar o `mutation.yml`.

#### Scenario: Score abaixo do limite

- **WHEN** um commit em `main` deixa o score do domínio de vigência em 65
- **THEN** o job `stryker` do run noturno seguinte falha

#### Scenario: Noite sem commit novo

- **WHEN** o último run verde do `mutation.yml` foi no mesmo SHA de `main`
- **THEN** o job `changes` sai com `run=false` e o job `stryker` é pulado

### Requirement: PR só de documentação

Um PR cujos arquivos alterados estão todos no grupo `docs` do `.github/affected-paths.yml` MUST
rodar no job `lint` só o Biome, a guarda de lockfile e o `openspec validate`, e SHALL pular os jobs
de pacote, as evals e o `sql-perf`.

#### Scenario: Só ADR e README

- **WHEN** um PR altera só `docs/adr/0032-gates-e-ferramentas-enxutos.md` e `README.md`
- **THEN** o escopo sai com `code: false` e `packages: false`, e o `lint` pula knip, jscpd, os testes dos scripts e o actionlint

#### Scenario: Workflow agendado alterado

- **WHEN** um PR altera só o `.github/workflows/mutation.yml`
- **THEN** o escopo sai com `code: true` e nenhum grupo de pacote, e o `lint` roda inteiro (actionlint e `ci-config.test.sh`)

### Requirement: DCO em todo commit do PR

Todo commit humano de um PR para `main` MUST ter `Signed-off-by:` com o e-mail do autor, conferido
pelo check `dco`.

#### Scenario: Commit sem DCO no PR

- **WHEN** um PR contém um commit humano sem `Signed-off-by:`
- **THEN** o check `dco` falha

### Requirement: E2E na stack de CI

Um PR que afeta `apps/web` ou `apps/api` MUST rodar o Playwright (Chromium e viewport mobile) contra
a stack descartável de `infra/ci`, com o estático e a API na mesma origem, a fixture única, LLM e
embeddings fake e uma sessão de teste criada sem endpoint HTTP; a stack SHALL usar só segredos
gerados na subida e nunca falar com provedor real.

#### Scenario: Pergunta pela mesma origem

- **WHEN** o e2e faz uma pergunta com a sessão de teste e abre o stream na stack de CI
- **THEN** o stream termina com `finish` e `[DONE]`, e a pergunta fica `answered`

### Requirement: Carga na stack de CI

Um PR que afeta `apps/api` MUST rodar o k6 `smoke` na stack descartável de `infra/ci`, e o k6 `load`
(20 usuários simultâneos) SHALL rodar toda semana e antes de um release. Os dois MUST usar LLM fake e
falhar quando um threshold for ultrapassado, e os roteiros MUST recusar endereço fora da stack.

#### Scenario: Latência acima do limite

- **WHEN** o p95 de `POST /api/v1/questions` passa do threshold no `load`
- **THEN** o job `k6` fica vermelho e o resumo mostra a métrica

#### Scenario: Endereço da Vercel

- **WHEN** `BASE_URL` é `https://tekoia.vercel.app`
- **THEN** o k6 aborta antes de qualquer request

### Requirement: Análise dinâmica com o ZAP

O ZAP baseline MUST rodar toda noite contra a stack de CI e, uma vez por semana e só de forma passiva,
contra o staging, sem chamar a API dele. O job SHALL falhar com qualquer alerta de risco médio ou alto
sem exceção registrada em `infra/ci/zap/excecoes.json`, e toda exceção MUST trazer a regra e o motivo.

#### Scenario: Header de segurança removido

- **WHEN** o site da stack deixa de mandar a CSP
- **THEN** o ZAP registra um alerta de risco médio e o job fica vermelho

#### Scenario: Alvo fora do ar

- **WHEN** o relatório não traz nenhum site
- **THEN** o job falha, sem contar como aprovado

### Requirement: Imagem da API sem vulnerabilidade alta

A imagem da API da stack de CI MUST ser varrida pelo Grype no mesmo job, que SHALL falhar com
vulnerabilidade high ou critical com correção publicada, a mesma regra do bundle no deploy.

#### Scenario: Imagem base com CVE critical

- **WHEN** o Grype acha na imagem `teko-api:ci` uma vulnerabilidade critical que já tem correção
- **THEN** o job fica vermelho
