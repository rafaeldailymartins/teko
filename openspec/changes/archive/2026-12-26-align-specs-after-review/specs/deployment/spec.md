## MODIFIED Requirements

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
