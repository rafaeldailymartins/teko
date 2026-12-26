# deployment Specification

## Purpose

Define como o Tekó chega à Vercel em staging e produção (F7; ADRs 0017, 0029, 0033 e 0038): a
configuração dos projetos aplicada por código (env vars, WAF e lockdown), a identidade do commit no
artefato, o deploy do tarball atestado com smoke, promote e rollback, a produção só a partir de um
commit verde no staging e o ensaio das migrações no banco de produção.

## Requirements

### Requirement: Env vars do projeto aplicadas por código

Antes de cada deploy, `scripts/vercel-env-sync.ts --env <ambiente>` MUST aplicar no ambiente
Production do projeto Vercel as env vars Config de `infra/vercel/env.<ambiente>.json` cuja fase já
chegou, escrevendo só as que faltam ou têm valor diferente, como tipo não sensível. O script MUST
falhar antes de qualquer escrita se faltar alguma Sensitive obrigatória para a fase, SHALL nunca
escrever `LLM_KILL_SWITCH` e MUST nunca imprimir o valor de uma env var.

#### Scenario: Config defasada

- **WHEN** o projeto tem `LOG_LEVEL=debug` e o JSON pede `info`, e todas as Sensitive existem
- **THEN** o script edita só `LOG_LEVEL`, mantém as Config iguais e cria as que faltam

#### Scenario: Sensitive faltando

- **WHEN** falta `DATABASE_URL` (obrigatória desde a F2) no projeto
- **THEN** o script termina com 1 nomeando `DATABASE_URL`, sem nenhuma escrita

#### Scenario: Kill switch ligado

- **WHEN** o projeto tem `LLM_KILL_SWITCH=true`
- **THEN** o sync não a altera nem imprime o valor, e o resumo a cita só pelo nome

#### Scenario: Projeto trocado

- **WHEN** `VERCEL_PROJECT_ID` é o id de produção e o script roda com `--env staging`
- **THEN** o script termina com 1 antes de chamar qualquer escrita

### Requirement: WAF aplicado por código, com lockdown versionado

`scripts/vercel-firewall.ts` MUST aplicar as regras de `infra/vercel/firewall-rules.json` por nome,
escrevendo só o que difere. `--lockdown on` MUST trocar a regra `deny-unknown-api` pelo payload
`lockdown` do JSON, e `--lockdown off` MUST voltar à normal. Sem `--lockdown`, um lockdown ativo
SHALL ser mantido, com aviso. O lockdown MUST levar a `/aviso/` por redirect temporário (307).

#### Scenario: Lockdown sem o redirect temporário

- **WHEN** o payload `lockdown` do JSON nega, redireciona para outro destino ou usa `permanent: true`
- **THEN** o script termina com 1 antes de chamar a API

#### Scenario: Projeto em dia

- **WHEN** as 3 regras do projeto têm o mesmo conteúdo do JSON
- **THEN** o script não escreve nada e informa `lockdown=off` e `changes=0`

#### Scenario: Lockdown pelo guarda de uso

- **WHEN** o guarda de uso roda `--env production --lockdown on`
- **THEN** a regra `deny-unknown-api` do `tekoia` passa ao payload de lockdown, `/pt-BR/` e `GET /api/v1/coverage` recebem 307 para `/aviso/` na borda, e `/aviso/` e `/healthz` respondem 200

#### Scenario: Lockdown antigo com deny

- **WHEN** a regra 1 ativa é um lockdown gravado antes, com `deny`, e o guarda roda `--lockdown on`
- **THEN** o script grava o payload com o redirect por `rules.update`

#### Scenario: Deploy durante o lockdown

- **WHEN** o deploy roda o sync sem `--lockdown` com o lockdown ativo
- **THEN** a regra 1 continua em lockdown, as outras são sincronizadas e o log traz um `::warning`

### Requirement: Identidade do commit no artefato

`scripts/build-vercel-output.ts` MUST gravar `GIT_SHA` (40 hex) e `APP_VERSION` (SemVer) no
`environment` do `.vc-config.json` da Function quando o build recebe o SHA, para que o tarball
atestado carregue o commit e o `/healthz` da deployment devolva o `gitSha` esperado. SHA ou versão
fora do formato MUST derrubar o build.

#### Scenario: Build do deploy

- **WHEN** o deploy monta o output com `GIT_SHA` do commit e `APP_VERSION=0.1.0-rc.1`
- **THEN** o `.vc-config.json` traz os dois em `environment` e o `/healthz` da deployment responde com o `gitSha` do commit

#### Scenario: Build local

- **WHEN** o script roda sem `GIT_SHA` nem `GITHUB_SHA`
- **THEN** o `.vc-config.json` sai sem `environment` e o `/healthz` responde `gitSha: unknown`

### Requirement: Deploy do tarball atestado

O `deploy.yml` MUST publicar em cada ambiente (`main` → staging; tag `v*` → produção) exatamente o
tarball atestado no mesmo run, por um build sem nenhum segredo. O push em `main` SHALL implantar só
quando muda o runtime ou o pipeline de deploy; tag `v*` e dispatch implantam sempre. O deploy MUST
conferir sha256 e atestação antes de qualquer escrita, e o domínio canônico SHALL só ir para a
deployment nova depois do smoke da URL única.

#### Scenario: Push em main

- **WHEN** um PR que muda `apps/api` entra em `main`
- **THEN** o staging recebe o tarball atestado daquele commit, o smoke da URL única e o do domínio canônico respondem com o `gitSha` do commit, e o resumo traz o sha256 verificado

#### Scenario: Push em main sem mudança de runtime

- **WHEN** um PR que só muda `docs/`, `openspec/` ou o `ops.yml` entra em `main`
- **THEN** o `deploy.yml` não roda, e a Function do staging não é invocada; ele roda quando o PR muda `apps/**`, `packages/**`, `infra/vercel/**`, o lockfile, o catálogo ou um script, workflow ou action do deploy

#### Scenario: Dependência do deploy fora do filtro

- **WHEN** o `deploy.yml`, um workflow reutilizável, uma action local ou um `.github/scripts/*.sh` que ele chama passa a usar um arquivo da raiz que o `paths` do push não cobre
- **THEN** o `ci-config.test.sh` falha nomeando o arquivo e quem o usa

#### Scenario: Atestação que não bate

- **WHEN** o tarball baixado no job de deploy não tem a atestação do `deploy.yml` para o commit ou o sha256 difere do build
- **THEN** o job para antes do migrate e nada é publicado

#### Scenario: Smoke da URL única falha

- **WHEN** o `/healthz` da deployment nova não devolve o `gitSha` esperado
- **THEN** o job falha sem `vercel promote`, e o domínio continua na deployment anterior

### Requirement: Rollback automático depois do promote

Uma falha depois do `vercel promote` (smoke canônico) MUST devolver o domínio, no mesmo job, à
deployment que estava nele antes do promote, por `vercel promote` dela, e conferir que o `/healthz`
do domínio devolve o `gitSha` dela; só sem deployment anterior conhecida o job SHALL usar
`vercel rollback`. O resumo do run SHALL trazer a seção ROLLBACK, com o tempo da volta, e dizer que
env vars e migrações não voltam.

#### Scenario: Smoke canônico vermelho

- **WHEN** o domínio canônico não responde com o `gitSha` novo em nenhuma das 6 leituras do smoke canônico (5 s entre elas) depois do promote
- **THEN** o job promove a deployment que estava no domínio, confere o `gitSha` dela no `/healthz`, termina vermelho e o resumo traz a seção ROLLBACK

#### Scenario: Exercício do rollback no staging

- **WHEN** o mantenedor roda o `deploy.yml` em `main` com `simulate_failure: true`
- **THEN** o deploy segue até o smoke canônico verde, falha de propósito e o domínio do staging volta à deployment anterior

#### Scenario: Exercício recusado na produção

- **WHEN** o `simulate_failure` vem num deploy de produção
- **THEN** o job `plan` termina com 1 antes de qualquer build ou deploy

### Requirement: Produção só a partir de commit verde no staging

A tag `v*` de produção MUST ser criada só pelo `release.yml`, com o token da App
`teko-release-bot`, para uma versão SemVer válida (pré-release aceita) e só se o último deploy de
staging do SHA atual de `main` terminou verde. O deploy de produção MUST repetir essa checagem antes
do build. Um run com `phase: redeploy` MUST NOT contar, porque não constrói o commit.

#### Scenario: Release de um commit verde

- **WHEN** o mantenedor roda o `release.yml` com `0.1.0-rc.1` e o último deploy de staging do SHA de `main` está verde
- **THEN** a tag `v0.1.0-rc.1` é criada nesse SHA e o deploy de produção espera o revisor

#### Scenario: Staging vermelho ou versão inválida

- **WHEN** o último deploy de staging do SHA falhou, ou a versão é `v0.1` ou já existe
- **THEN** o `release.yml` falha sem criar a tag

#### Scenario: Só um redeploy no commit

- **WHEN** o único run verde do `deploy.yml` para o SHA é um `phase: redeploy`
- **THEN** a checagem falha dizendo que nenhum deploy de staging construiu o commit

### Requirement: Redeploy para rotação de Sensitive

O `deploy.yml` com `phase: redeploy` MUST fazer `vercel redeploy` da deployment de produção atual do
projeto (sem novo build nem migrate), depois do env sync, com smoke contra o `meta.gitSha` dela,
`promote` e rollback em falha depois do promote.

#### Scenario: Rotação

- **WHEN** o mantenedor troca uma Sensitive e roda o deploy com `phase: redeploy` em `main`
- **THEN** o staging passa a servir uma deployment nova do mesmo commit, que lê a Sensitive nova

### Requirement: Ensaio das migrações no banco de produção

O `neon-rehearsal.yml` (reutilizável) MUST criar um branch efêmero do `teko-prod` pela API do Neon,
rodar `drizzle-kit migrate` nele, conferir as extensões (`vector` >= 0.8.0, `unaccent`, `pg_trgm`,
`btree_gist`) e os `hnsw.*` em `pg_settings`, e SHALL apagar o branch sempre, mesmo com falha. Sem a
API key ou o id do projeto no environment `release-rehearsal`, MUST avisar e terminar verde.

#### Scenario: Migração quebrada

- **WHEN** uma migração nova falha no branch efêmero
- **THEN** o rehearsal fica vermelho, o branch é apagado e o deploy de produção não roda

#### Scenario: Environment vazio

- **WHEN** o `release-rehearsal` não tem `NEON_API_KEY_PROD`
- **THEN** o job registra um `::warning` e termina verde, sem chamar o Neon

### Requirement: Corpus da produção promovido no deploy

O deploy de produção (`phase: deploy`) MUST promover o snapshot do `corpus/corpus.lock.json` do
commit implantado (`cli snapshot promote --lock`) num passo do job `deploy`, depois das migrações e
antes do env sync e do `vercel deploy`, com a URL do owner e o store só no `env` desse passo. Uma
recusa MUST terminar o job com `::error` antes de qualquer escrita na Vercel. O passo SHALL nunca
fazer rollback de corpus, e o deploy de staging SHALL nunca promover snapshot.

#### Scenario: Produção sem corpus

- **WHEN** a tag `v*` é implantada com a produção migrada e sem nenhuma versão de corpus
- **THEN** o snapshot do lock é promovido antes do `vercel deploy`, e o smoke da URL da deployment encontra a `corpusVersion` do lock em `/api/v1/coverage`

#### Scenario: Lock exportado antes de uma migração nova

- **WHEN** a última migração da produção difere da do snapshot do lock
- **THEN** o passo termina com `::error`, o job para e nada é publicado na Vercel

#### Scenario: Produção à frente do lock

- **WHEN** a produção está numa versão de corpus mais nova que a do lock (depois de um rollback de corpus)
- **THEN** o passo não escreve nada, avisa com `::warning` e o deploy segue

#### Scenario: Deploy de staging

- **WHEN** um push em `main` implanta o staging
- **THEN** o passo do `promote-corpus` não roda
