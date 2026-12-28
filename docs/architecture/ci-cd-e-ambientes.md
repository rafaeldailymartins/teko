# CI/CD, branches e ambientes

## Branches: trunk-based (ADR 0033)

- `main` é o tronco e o branch padrão. **Push em `main` = staging**, quando muda o runtime ou o
  pipeline de deploy (`paths` do `deploy.yml`: `apps/**`, `packages/**`, `infra/vercel/**`, o
  lockfile e o catálogo, os scripts e workflows do deploy). Commit só de docs, specs, ops ou
  ingestão não implanta: smoke e system test gastam Active CPU, e sem usuários a automação não gasta
  cota (mudança `zero-idle-vercel-cpu`). Para implantar à mão: Actions → Deploy → Run workflow.
- **Produção sai por tag `v*`**, criada só pela App `teko-release-bot` (ruleset `release-tags`).
- Branches de trabalho saem de `main` com um prefixo permitido: `feature/`, `fix/`, `chore/`,
  `docs/`, `refactor/`, `perf/`, `test/`, `ci/`, `build/` (mais `dependabot/**/*`).
- PR para `main` com **squash** (título em Conventional Commits, escopo da lista única do
  `pr-title`); merge commit e rebase desligados; auto-merge e exclusão do head branch ligados.
- Commits assinados (SSH) e com DCO (`git commit -s`). Para atualizar a branch de um PR, use
  `gh pr update-branch`: o `dco` só isenta o merge commit feito pelo `web-flow`.

**Rulesets** (só rulesets, sem branch protection clássica):

- **`checks-main`** (alvo `~DEFAULT_BRANCH`, sem bypass): `deletion`, `non_fast_forward`,
  `required_signatures`, PR com squash e resolução de threads, `required_status_checks` sem
  `strict` (desligado em 2026-11-12: o branch do PR não precisa estar atualizado com `main`) com
  `ci-gate`, `pr-title`, `dco`, `Analyze (javascript-typescript)` e `Analyze (python)` (o
  `Analyze (actions)` saiu em 2026-11-13, ADR 0032), e `code_scanning` (CodeQL,
  `high_or_higher`).
- **`review-main`**: PR obrigatório com **0 aprovações** e sem code owner (mantenedor único; assim
  o auto-merge funciona, inclusive no Dependabot). Com um segundo mantenedor, volta para 1
  aprovação + code owners + `dismiss_stale_reviews_on_push`. O check "Code-Review" do Scorecard
  fica em 0 enquanto isso.
- **`release-tags`** (`refs/tags/v*`): criação, alteração e exclusão só pela App.
- **`branch-names`**: só os prefixos acima, `main` e `dependabot/**/*`. No fnmatch do GitHub, `x/**`
  cobre um nível só (`fix/a` passa, `fix/a/b` não); o Dependabot usa dois ou mais
  (`dependabot/npm_and_yarn/…`) e precisa do `/**/*`.
- **`CODEOWNERS`**: `* @rafaeldailymartins`, com entradas para `.github/`, domínio, migrações,
  evals, specs, `corpus/` e `infra/` (informativo enquanto a revisão de code owner não for exigida).

**Checks.** `ci-gate` (`re-actors/alls-green`, com `!cancelled()`) é o único agregador de PR, no
`pr-gate.yml`, que chama via `workflow_call` os workflows de PR; o job `affected` decide o que roda
e os não afetados terminam `skipped` (permitidos no `allowed-skips`). Fora do agregador:
`Analyze (*)` (workflow próprio, para o nome do check não ganhar prefixo), `pr-title` e `dco`. O
SonarQube Cloud analisa, mas não reprova o `ci-gate`.

**`affected`.** `turbo query affected --packages` para `web`, `api` e `shared`; os grupos de
caminhos de `.github/affected-paths.yml` dão `ingest`, `rag` (inclui
`adapters/out/{reranker,embeddings}/**`), `llm` e `docs` (`docs/**`, `openspec/**`, `*.md`). PR só
de docs roda o mínimo (`spec:validate`, lint de markdown se houver, higiene). Mudança só em
workflow agendado ou de ingestão não marca tudo como afetado.

## Releases (git-cliff + App `teko-release-bot`)

Versão única do produto, SemVer `vX.Y.Z`, sincronizada nos `package.json` e no `pyproject.toml`.

1. `release.yml` em `workflow_dispatch` (input `bump`: auto, patch, minor, major): `git cliff
   --bumped-version`, gera o `CHANGELOG.md` e abre, pela App (commit assinado via
   `createCommitOnBranch`), o PR `chore(release): vX.Y.Z` para `main`.
2. Depois do merge, a App cria a tag `vX.Y.Z` no commit do merge.
3. O push da tag dispara o `release.yml`:
   - job **`release-gate`**: `neon-rehearsal` (environment `release-rehearsal`: branch efêmero do
     `teko-prod`, `drizzle-kit migrate`, checagem de extensões, exclusão do branch), evals completas
     (geração + red team, snapshot travado), e2e, k6 `load`, ZAP baseline, `spec:validate` e
     `staging-verified` (smoke e system test verdes no staging para o mesmo SHA);
   - jobs de produção (environment `production`, revisor obrigatório): build e atestação do
     `.vercel/output`, `drizzle-kit migrate` na produção, release imutável com o tarball, o SBOM e
     a atestação, `promote-corpus`, `vercel deploy --prebuilt` + `promote` e smoke de produção
     (falha → rollback).
4. **Hotfix** é um release patch a partir de `main`. O `prod-vuln-scan` diário avisa de high ou
   critical na produção; quem dispara o release é o mantenedor.

**Até a F9** ([ADR 0038](../adr/0038-release-minimo-da-f7.md)): o `release.yml` mínimo só recebe a
versão (SemVer, pré-release aceita), confere o último deploy de staging do SHA de `main`
(`.github/scripts/staging-verified.sh`) e cria a tag pela App; o push da tag dispara o `deploy.yml`
de produção, que repete a checagem, roda o `neon-rehearsal.yml` e pede o revisor no `build` e no
`deploy`. O `promote-corpus` já roda desde a F7, como passo do job `deploy` (revisão de 2026-11-18
da ADR 0038; [Deploy e rollback](#deploy-e-rollback)).

## Dependabot

- `target-branch` = branch padrão, semanal (segunda, 06:00 America/Sao_Paulo), `cooldown` de 7 dias
  (14 em major); grupos por família (prod e dev minor-patch, OTel, PostHog, Langfuse, TanStack,
  testing); `ignore` de major em `@opentelemetry/*` e `@fastify/otel` até o Langfuse suportar OTel 3.
- Sobem à parte: o Docling com o torch, num grupo próprio, porque obriga a reextrair os PDFs do corpus
  ([ADR 0011](../adr/0011-docling-e-parser-rcte.md)); e a imagem do pgvector, à mão, junto com a versão
  do Neon.
- Ecossistemas: npm (`/`, `tools/vercel-cli`, `tools/posthog-cli`), `github-actions` (`/` e `.github/actions/*`), `uv`
  (`tools/ingest`), `docker` e `docker-compose`.
- `commit-message` com prefixo `chore` e escopo (`chore(deps): …`, `chore(deps-dev): …`).

## Workflows

Comum a todos: `permissions: {}` no topo, harden-runner como primeiro passo, checkout com
`persist-credentials: false`, `timeout-minutes` em todo job, concurrency com cancelamento em PR e
sem cancelamento em deploy, setup em `.github/actions/setup` (pnpm, Node 24, `--frozen-lockfile`),
cache do Turbo salvo só em push no tronco.

| Workflow                | Gatilho                                          | Conteúdo                                                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pr-gate.yml`           | PR                                               | `affected` → `ci.yml`, `security.yml`, `perf.yml` (perfil `pr`), `e2e.yml` (F4), `evals.yml` → `ci-gate`                                                                                                              |
| `ci.yml`                | `workflow_call`; push no tronco                  | camada rápida, integração, build e guards, `migration-guard`, Python, retrieval evals (se `rag`/`ingest`), Sonar informativo                                                                                          |
| `codeql.yml`            | PR, push no tronco, semanal                      | `Analyze (*)`                                                                                                                                                                                                         |
| `pr-hygiene.yml`        | PR                                               | `pr-title`, `dco`, labeler (o `gitflow-guard` saiu com o trunk-based)                                                                                                                                                 |
| `security.yml`          | `workflow_call`; push; agendado                  | Semgrep, gitleaks, zizmor, dependency-review (PR); `pnpm audit` e osv-scanner no `audit.yml`, fora do PR                                                                                                              |
| `scorecard.yml`         | push no tronco, semanal                          | `publish_results: true`                                                                                                                                                                                               |
| `mutation.yml`          | nightly                                          | Stryker em `apps/api` e `packages/shared`, só se houver commit novo desde o último run verde                                                                                                                          |
| `perf.yml`              | `workflow_call` (perfil `pr`); domingo; dispatch | `sql-perf` e k6 `smoke` no PR; k6 `load` no domingo e por dispatch, na stack de CI                                                                                                                                    |
| `e2e.yml`               | `workflow_call` (PR, se web ou api); nightly     | stack de CI (`infra/ci/up.sh`), Playwright Chromium + mobile (F4); axe e jornadas de interface (F5)                                                                                                                   |
| `evals.yml`             | `workflow_call`; segunda e quinta; dispatch      | `generation` (por modelo da cadeia) e `red-team`, na stack de CI com o LLM real (environment `evals`)                                                                                                                 |
| `dast.yml`              | nightly; terça; dispatch; PR que o altera        | ZAP baseline e Grype da imagem na stack de CI; ZAP passivo no staging; sem segredos                                                                                                                                   |
| `ingest.yml`            | dispatch; `workflow_call` do `source-watch`      | neon-transfer → discover → extract → load → corpus-eval → lock-pr; modo `eval-only` ([ingestão](ingestao-e-avaliacao.md#ingestyml))                                                                                   |
| `source-watch.yml`      | cron diário                                      | `detect` (environment `staging`), `mark-coverage` (environment `corpus-watch`), `ingest` (se houver mudança) e `watch-errors`                                                                                         |
| `deploy.yml`            | push no tronco → staging; tag `v*` → produção    | um só `.vercel/output` (estático + Function) por ambiente: build, tarball, scan, attest, migrate, env sync, WAF, deploy, smoke                                                                                        |
| `neon-rehearsal.yml`    | `workflow_call` (deploy de produção); dispatch   | branch efêmero do `teko-prod`, `drizzle-kit migrate`, extensões e exclusão do branch (environment `release-rehearsal`)                                                                                                |
| `smoke.yml`             | `workflow_call`; dispatch                        | smoke canônico (`scripts/smoke.ts`), inputs `environment` e `expected-sha`, sem environment; o rollback fica no deploy                                                                                                |
| `system-test.yml`       | `workflow_call`; dispatch; só `main`             | system test do staging (Playwright, `apps/web/system/`), environment `staging`, segredo `SYSTEM_TEST_PASSKEY`                                                                                                         |
| `release.yml`           | dispatch                                         | F7: tag `v*` pela App se o staging do SHA está verde (ADR 0038); F9: PR de release, `release-gate` e release imutável                                                                                                 |
| `ops.yml`               | cron diário, semanal e de 10 min                 | cotas e CU-h, expiração de tokens, Grafana e modelos do Langfuse as code, `vercel-usage` (environment `ops`); `coverage-age` (`corpus-watch`); `weekly-maintenance` (`maintenance`); `prod-vuln-scan` (diário, `ops`) |
| `audit.yml`             | push no tronco, diário e todo deploy             | `pnpm audit` (raiz e CLIs isoladas) e osv-scanner                                                                                                                                                                     |
| `sonar.yml`             | `workflow_call` (`pr-gate.yml` e `ci.yml`)       | análise informativa do SonarQube Cloud                                                                                                                                                                                |
| `corpus-eval-label.yml` | rótulo `corpus-eval` num PR do repositório       | dispara o `ingest.yml` em `eval-only` com o SHA do PR                                                                                                                                                                 |

## Environments e segredos

| Environment         | Ref permitido              | Proteção             | Segredos / vars                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | -------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staging`           | `main`                     | nenhuma              | `VERCEL_TOKEN`, `VERCEL_AUTOMATION_BYPASS_SECRET`, vars `VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` (`tekoia-staging`), `NEON_STAGING_MIGRATE_URL`, `NEON_API_KEY_STAGING`, `CF_ACCOUNT_ID`/`CF_AI_TOKEN`, `SYSTEM_TEST_PASSKEY`; PostHog: `POSTHOG_CLI_API_KEY` e vars `POSTHOG_CLI_PROJECT_ID`, `NEXT_PUBLIC_POSTHOG_ERRORS_KEY` e `POSTHOG_PROJECT_KEY` (`source-watch`) |
| `production`        | tag `v*`                   | revisor (mantenedor) | equivalentes de produção (`VERCEL_TOKEN` próprio, bypass, `VERCEL_PROJECT_ID` do `tekoia`), `NEON_PROD_MIGRATE_URL`; PostHog: `POSTHOG_CLI_API_KEY` e vars `POSTHOG_CLI_PROJECT_ID`, `NEXT_PUBLIC_POSTHOG_ERRORS_KEY` e `NEXT_PUBLIC_POSTHOG_KEY`                                                                                                                   |
| `maintenance`       | `main`                     | nenhuma              | `NEON_PROD_APP_URL` e `NEON_STAGING_APP_URL` (`teko_app`)                                                                                                                                                                                                                                                                                                           |
| `release-rehearsal` | tag `v*`                   | nenhuma              | `NEON_API_KEY_PROD` (project-scoped), `NEON_PROD_PROJECT_ID`                                                                                                                                                                                                                                                                                                        |
| `evals`             | todas (forks sem segredos) | nenhuma              | `GEMINI_API_KEY_CI`, `GROQ_API_KEY_CI` (projeto Google de CI, sem billing)                                                                                                                                                                                                                                                                                          |
| `corpus-watch`      | `main`                     | nenhuma              | `NEON_PROD_WATCH_URL` e `NEON_STAGING_WATCH_URL` (`teko_watch`)                                                                                                                                                                                                                                                                                                     |
| `ops`               | `main`                     | nenhuma              | API keys do Neon, `GRAFANA_SA_TOKEN`, chaves de admin do Langfuse, `VERCEL_USAGE_TOKEN` (distinto dos de deploy), vars dos projetos e das expirações                                                                                                                                                                                                                |

- Os artefatos de ingestão usam o `GITHUB_TOKEN` com `contents: write` só nos jobs que gravam
  (ADR 0030); não há PAT de terceiros no environment `staging`.
- No nível do repositório: `RELEASE_APP_ID`, `RELEASE_APP_PRIVATE_KEY`, var `RELEASE_APP_CLIENT_ID`,
  `STRYKER_DASHBOARD_API_KEY`, `SONAR_TOKEN` (também como segredo do Dependabot).
- Chaves de LLM, Langfuse de runtime, Better Auth e OTLP do Grafana ficam **só** nas env vars
  Sensitive de cada projeto Vercel. No Hobby, todo token da Vercel tem escopo da conta inteira; por
  isso cada uso tem um token próprio e o `ops` roda com harden-runner em `block`.
- A regra de branch de um environment, num `pull_request`, é avaliada contra `refs/pull/N/merge`
  (ADR 0024): nenhum environment com segredo sensível é usado em PR.
- Quem cadastra segredos é o mantenedor (`gh secret set NOME --env <env>`); segredos nunca passam
  pelo chat nem pelo código.

## Deploy e rollback

Um deploy publica, de uma vez, o estático e a Function do mesmo commit (ADR 0029), pelo
`deploy.yml` (jobs `plan` → `audit` → `build` → `neon-rehearsal` na produção → `deploy`; o `build`
não recebe nenhum segredo; [runbook](../runbooks/deploy.md)):

1. `pnpm install --frozen-lockfile`, `pnpm audit --prod` e osv-scanner no commit exato;
2. build da API (tsdown) e do web (export, com `NEXT_PUBLIC_POSTHOG_ERRORS_KEY` e
   `NEXT_PUBLIC_TEKO_RELEASE`), chunk ids do PostHog injetados offline e o pós-build do web de novo
   (composite `posthog-sourcemaps`, modo `inject`; ADR 0037), `pnpm deploy --prod` da API e
   `scripts/build-vercel-output.ts` (sem `vercel pull` nem `vercel build`, ADR 0017; os `.map` do web
   ficam fora do `static/`); nenhum segredo entra no build. Depois do build, o modo `upload` da mesma
   composite envia os source maps ao PostHog com `teko@<versão>` (chave pessoal
   `POSTHOG_CLI_API_KEY` do environment);
3. `scripts/pack-vercel-output.ts`: tarball determinístico, sem `.vercel/.env*` nem
   `project.json`, gitleaks nele e sha256;
4. SBOM (syft) e Grype; `actions/attest` (provenance e SBOM); o tarball sobe como artifact
   `vercel-output-<ambiente>` (30 dias no staging, 90 na produção); o asset do release entra na F9;
5. no job `deploy`: sha256 e `gh attestation verify` do tarball antes de qualquer escrita, depois
   `drizzle-kit migrate` na URL direta, conferindo `extversion` e `pg_settings`
   (`.github/scripts/neon-extensions-check.sh`); na produção, o `promote-corpus` (`cli snapshot
   promote --lock corpus/corpus.lock.json`, mesma URL do owner): confere o sha256 do manifesto
   contra o lock e promove o snapshot dele
   ([ingestão](ingestao-e-avaliacao.md#snapshot-promoção-e-rollback)). Com a produção já na versão
   do lock, ou à frente dela depois de um rollback de corpus, não muda nada; recusa (migração
   incompatível, snapshot ausente, sha256 diferente) para o deploy antes da Vercel. É um passo do
   job `deploy`, para não pedir mais uma aprovação do environment `production`; o staging recebe o
   corpus da ingestão;
6. sync da Config de `infra/vercel/env.<ambiente>.json` (`scripts/vercel-env-sync.ts`, falha se
   faltar Sensitive) e das regras do WAF (`scripts/vercel-firewall.ts`, que mantém um lockdown
   ativo);
7. `vercel deploy --prebuilt --prod --skip-domain --archive=tgz --meta artifactSha256=<sha256>
   --meta gitSha=<sha>`; o commit e a versão vão no `environment` do `.vc-config.json` do tarball;
8. smoke da URL única: `node scripts/smoke.ts --mode deployment`, com o bypass de automação
   (`VERCEL_AUTOMATION_BYPASS_SECRET`) no header `x-vercel-protection-bypass`;
9. `vercel promote`, e o smoke canônico (`scripts/smoke.ts --mode canonical`) no domínio do
   ambiente (no staging, depois o system test, `system-test.yml`);
   falha depois do promote → `vercel promote` da deployment que estava no domínio (lida antes do
   promote), com o `gitSha` conferido no `/healthz`, no mesmo job ([runbook](../runbooks/rollback.md));
   o dispatch com `simulate_failure` (só staging) exercita esse caminho.

`phase: redeploy` (dispatch) faz `vercel redeploy` da deployment de produção atual, para rotação de
Sensitive, com env sync, smoke, promote e rollback.

**O que garante que produção roda o código do CI:** o `--prebuilt` envia exatamente o output
atestado, com a atestação verificada antes, a `meta.artifactSha256` na deployment e o
`VERCEL_TOKEN` restrito aos environments (a Vercel não tem OIDC para deploy nem expõe digest dos
arquivos).

**Rollback.** `vercel promote` da deployment certa (a que estava no ar ou uma mais antiga). O
`vercel rollback` escolhe a deployment de produção criada antes da atual, mesmo uma que nunca foi
promovida, e por isso só entra quando não há deployment anterior conhecida. Até a F9, a âncora é o artifact atestado
do run (90 dias; `gh attestation verify` + `vercel deploy --prebuilt`); depois, o tarball do release. Env vars não voltam junto. O
corpus tem rollback próprio ([ingestão](ingestao-e-avaliacao.md#snapshot-promoção-e-rollback)).

### Smoke

`scripts/smoke.ts` (Node 24, sem dependências; testes em `scripts/smoke.test.ts`), cerca de 15
requests, sem LLM nem sessão. Contrato fixo, o mesmo do deploy e do `smoke.yml`:

```bash
node scripts/smoke.ts --env staging|production --mode deployment|canonical \
  --base-url <url> --expected-sha <40 hex> [--out <arquivo.json>]
```

Sai com 0 (verde), 1 (alguma checagem falhou) ou 2 (argumento inválido, sem request nenhum).

- **Checagens dos dois modos:** `/healthz` e `/api/healthz` com o `gitSha` esperado e o `env`;
  `GET /` → 302 para `/en/` ou `/pt-BR/` pelo `Accept-Language`, com `private, no-store`; `/pt-BR/`
  e `/en/` com os headers do estático e a CSP do documento; duas leituras de `GET /api/v1/coverage`
  (a primeira de uma instância lê o Neon), com `no-store` e sem `x-vercel-cache` HIT; stream sem
  sessão → 401 `unauthenticated` e com `Origin` de outro site → 403 `forbidden`.
- **`--mode deployment`** (URL única, antes do `promote`): a `--base-url` precisa ser
  `https://<projeto>-<...>.vercel.app` do projeto do ambiente, e cada request leva o header
  `x-vercel-protection-bypass` com o `VERCEL_AUTOMATION_BYPASS_SECRET` do env (nunca argumento,
  log ou relatório). A checagem `deployment-protection` confere que a URL sem o header não chega à
  API (401/403 ou redirect para o login da Vercel).
- **`--mode canonical`** (domínio público, depois do `promote`): a `--base-url` precisa ser o
  `WEB_ORIGIN` de `infra/vercel/env.<env>.json`. Soma o WAF (`GET /api/qualquer-coisa` → 403) e o
  domínio antigo (`teko-api.vercel.app` ou `teko-api-staging.vercel.app` → 308 para o canônico, com
  o caminho). Só o `/healthz` e o `/api/healthz` repetem, e só enquanto servirem o `gitSha` anterior
  (até 6 vezes cada, com 5 s): logo depois do `promote`, a Vercel ainda pode servir a deployment
  antiga por um instante, mesmo numa request feita depois de outra já ter caído na nova.
- **Relatório:** `--out` (dentro do repositório) grava o JSON com status, tentativas e tempo de cada
  checagem (o primeiro `/healthz` mede o cold start); com `GITHUB_STEP_SUMMARY`, uma tabela vai para
  o resumo do job.

O `smoke.yml` roda o modo canônico por `workflow_call` ou à mão (inputs `environment` e
`expected-sha`; sem sha, vale o do `/healthz`), sem environment do GitHub: não há segredo, e a
produção não pede aprovação. O modo deployment roda dentro do deploy, que tem o bypass.

### System test

Staging, depois do smoke canônico: projeto Playwright separado
(`apps/web/playwright.system.config.ts`, testes em `apps/web/system/`, fora da suíte e2e), Chromium
só, 1 worker, sem retry, sem trace nem vídeo. Workflow `system-test.yml` (`workflow_call` com
`expected-sha`, ou à mão), só em `main`, environment `staging`.

1. **Login por passkey** do usuário persistente de teste: a credencial do segredo
   `SYSTEM_TEST_PASSKEY` (JSON com `version`, `rpId`, `credentialId`, `privateKey` PKCS#8,
   `userHandle` e `signCount`, binários em base64) vai para um autenticador virtual do Chromium (CDP
   `WebAuthn.addVirtualAuthenticator` e `WebAuthn.addCredential`), com um contador que cresce entre
   runs. O mantenedor registra a passkey com `apps/web/system/register-passkey.ts`
   ([runbook](../runbooks/system-test.md)); sem o segredo, o job avisa e termina verde.
2. **1 pergunta** do pool versionado de 30 (`apps/web/system/questions.json`), escolhida por
   `run_number`, num dos 24 meses mais recentes que a família cobre (lidos do `/api/v1/coverage`),
   com o stream até o `finish` e o `[DONE]`.
3. **Repetição** da mesma pergunta: `answered` com `meta.cached: true`.
4. **Recusa fora da cobertura** (`out_of_coverage`, sem LLM e sem cota).
5. **Troca de idioma** no chat, mantendo a query.

No máximo 2 gerações por run: a primeira pergunta, e a repetição só se o cache falhar (e então o
teste reprova). O mesmo caminho da passkey (cadastrar, exportar, importar, entrar) roda a cada PR no
e2e `apps/web/e2e/passkey.spec.ts`, na stack de CI.
