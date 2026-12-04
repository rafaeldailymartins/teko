## MODIFIED Requirements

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
