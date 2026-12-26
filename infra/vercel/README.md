# Vercel: projetos `tekoia` e `tekoia-staging`

Web e API ficam na **mesma origem**, num projeto Vercel por ambiente (ADR 0029): o export estático
do Next vai para o `static/` do `.vercel/output`, servido pela CDN sem invocar nada, e só `/api/*`
e `/healthz` chegam a **uma única Function Fastify** em Fluid compute, na região `gru1`
(São Paulo, AWS sa-east-1, a mesma dos projetos Neon). O código não tem entrypoint específico de
plataforma: o mesmo `apps/api/src/server.ts` roda na Vercel, na stack de CI e no `pnpm dev`;
`RUNTIME_TARGET` escolhe os adapters (`apps/api/src/config/platform.ts`).

Este diretório guarda o que é versionável da configuração:

| Arquivo               | Conteúdo                                                                               |
| --------------------- | -------------------------------------------------------------------------------------- |
| `firewall-rules.json` | As 3 regras custom do WAF por projeto (payloads de `vercel firewall rules add --data`) |
| `env.production.json` | Env vars do `tekoia`: valores Config e só os **nomes** das Sensitive                   |
| `env.staging.json`    | O mesmo para o `tekoia-staging`                                                        |
| `README.md`           | Este checklist (aplicado na F0, reconferido à mão todo mês)                            |

A configuração do projeto que vive no repositório fica em `apps/api/vercel.json` e
`apps/api/.vercelignore`.

## Projetos

| Projeto (id)                                          | Ambiente lógico | Domínio canônico (`WEB_ORIGIN`)     | Domínio antigo (308)                  | Neon           |
| ----------------------------------------------------- | --------------- | ----------------------------------- | ------------------------------------- | -------------- |
| `tekoia` (`prj_Oe6xdCbPyqiwfNcz1n2KvsCP09as`)         | `production`    | `https://tekoia.vercel.app`         | `https://teko-api.vercel.app`         | `teko-prod`    |
| `tekoia-staging` (`prj_rgXwv6zcTTb1UPU1qkEMrAWu6hY5`) | `staging`       | `https://tekoia-staging.vercel.app` | `https://teko-api-staging.vercel.app` | `teko-staging` |

- Os projetos nasceram como `teko-api` e `teko-api-staging` (F0/F1) e foram renomeados em
  2026-11-12 (ADR 0029). Os domínios antigos continuam nos projetos e respondem 308 para o
  canônico do mesmo projeto (rota com `has: host` no `config.json`, `scripts/build-vercel-output.ts`):
  o cookie de sessão e o `rpID` das passkeys dependem de um host único. `teko.vercel.app` é de
  terceiros.
- Os dois ficam no time Hobby pessoal. Staging é um **projeto à parte**, não um Preview: cada
  projeto só recebe deploys `--prod`, e todas as env vars vão no ambiente Production do projeto.
- Postura não comercial (Hobby): o Tekó é gratuito e MIT, sem anúncios, afiliados, patrocínio
  exibido ou plano pago. Um link de doação é permitido (ADR 0004).

## Configuração de cada projeto (checklist)

Aplicar nos dois projetos, no dashboard (Project Settings), e conferir todo mês.

Conferido pela API da Vercel em 2026-11-17, nos dois projetos (`GET /v9/projects`, firewall ativo e
integrações do time): os itens marcados batem; integrações do marketplace: nenhuma, e nenhum cron
definido. Os de "Time e conta" não aparecem na API e foram conferidos no dashboard no mesmo dia:
2FA por app autenticador, "Improve models with my data" desligado em Data Preferences, AI Gateway
sem nenhuma API key e nenhum cartão em Billing Information.

**Build and Deployment**

- [x] **Root Directory:** `apps/api`.
- [x] **Include files outside the Root Directory in the Build Step:** ligado (padrão de projetos
      novos). A Function importa `packages/shared` e precisa do `pnpm-lock.yaml` da raiz.
- [x] **Framework Preset:** Fastify. O `vercel.json` também fixa `"framework": "fastify"`.
- [x] **Node.js Version:** 24.x. O `apps/api/package.json` declara `engines.node: "24.x"` (o padrão
      de projetos novos é 26.x), e a API recusa subir com outra major quando
      `RUNTIME_TARGET=vercel` em staging ou produção.
- [x] **Travas de boot** (`apps/api/src/config/env.ts`): em staging e produção, `RUNTIME_TARGET`
      precisa estar definido explicitamente (sem default) e não pode ser `node`; com a variável de sistema
      `VERCEL=1` presente, qualquer valor diferente de `vercel` impede o boot (vale também para
      `vercel dev`/`vercel env pull`). Os `env.*.json` deste diretório já definem `RUNTIME_TARGET=vercel`.
- [x] **Install/Build Command:** sem efeito. O deploy é sempre `--prebuilt` de um `.vercel/output`
      montado no CI (ADR 0017); a Vercel não instala nem constrói nada.

**Functions**

- [x] **Fluid compute:** ligado (também `"fluid": true` no `vercel.json`).
- [x] **Function Region:** `gru1` (também `"regions": ["gru1"]`). O Hobby permite uma região só.
- [x] Memória/CPU: o padrão do Hobby (2 GB / 1 vCPU, fixo). Com Fluid, memória não vai no
      `vercel.json`.
- [x] `maxDuration`: 120 s (100 s de stream + 20 s de reserva), com `supportsCancellation: true`,
      declarados no `.vc-config.json` da Function `index` por `scripts/build-vercel-output.ts`. O bloco
      `functions` do `vercel.json` não vale para output pronto. A env Config `FUNCTION_MAX_DURATION_S`
      acompanha o valor e é obrigatória com `RUNTIME_TARGET=vercel`, sem padrão (a API calcula o prazo
      de cada invocação a partir dela, porque o `@vercel/functions` 3.7.6 não tem `getDeadline`), e o
      teste do script exige os dois iguais. Sem
      `supportsCancellation`, a Function não percebe a desconexão do cliente (spike F1 (b)).

**Git**

- [x] **Nenhum repositório Git conectado.** O deploy só acontece pela CLI, no Actions. O
      `"git": { "deploymentEnabled": false }` do `vercel.json` é uma segunda barreira, caso alguém
      conecte o repositório por engano.

**Deployment Protection** (os dois projetos, inclusive o staging)

- [x] **Vercel Authentication: Standard Protection** (o padrão). O domínio de produção de cada
      projeto fica público, porque serve a web e a API ao navegador; as URLs únicas de deployment e
      os deployments antigos exigem login na Vercel.
- [x] **Nunca "All Deployments"**: bloquearia o navegador no domínio de produção.
- [x] **Protection Bypass for Automation:** um segredo por projeto, guardado no environment do
      GitHub como `VERCEL_AUTOMATION_BYPASS_SECRET` e usado só pelo smoke da URL única, antes do
      `promote` (`scripts/smoke.ts --mode deployment`, header `x-vercel-protection-bypass`). O smoke
      nunca cria um bypass novo e só manda o segredo para uma URL única do projeto do ambiente.
- [x] Password Protection e Trusted IPs: indisponíveis no Hobby; não usar.

**Firewall** (`firewall-rules.json`)

- [x] As 3 regras custom de cada projeto, ativas: (1) negar `/api/*` fora dos prefixos conhecidos
      (o estático passa), (2) negar métodos diferentes de GET e HEAD fora de `/api/*` e `/healthz`,
      (3) rate limit de 10 `POST` por IP em 60 s no stream (a única de rate limit do Hobby).
- [x] Nenhuma regra com `challenge`; Attack Challenge Mode só como último recurso, ligado à
      mão no dashboard (o navegador resolve o desafio, mas monitores e o smoke não).
- [x] Aplicação: `scripts/vercel-firewall.ts --env <ambiente>` a cada deploy (`deploy.yml`, F7),
      pela API REST de firewall, comparando por nome e escrevendo só o que difere; o smoke confere o
      efeito (`GET /api/qualquer-coisa` → 403).
- [x] **Lockdown** (payload `lockdown` do JSON): `node scripts/vercel-firewall.ts --env <ambiente>
  --lockdown on|off [--dry-run]` troca a regra 1 por uma que redireciona (307, `permanent: false`)
      para a página de aviso `/aviso/` tudo exceto `/healthz`, `/api/healthz`, a própria página
      (`/aviso/*`), `/_next/static/*` e `/favicon.ico`. A página é do export do web
      (`apps/web/src/app/aviso`), bilíngue e sem chamada à API, e o `build-vercel-output.ts` falha sem
      ela; o script recusa um lockdown que negue, leve a outro destino ou use redirect permanente. Quem
      liga é o guarda de uso (95% de uma cota) ou o mantenedor; o sync do deploy mantém um lockdown
      ativo, e só `--lockdown off` volta ao normal. Com `GITHUB_OUTPUT`, o script grava
      `lockdown=on|off` e `changes=<n>`.

**Time e conta**

- [x] 2FA na conta.
- [x] Opt-out de **Model Training** nas configurações do time (por padrão, os Termos permitem treino
      com o conteúdo de contas Hobby).
- [x] AI Gateway, integrações do marketplace e Vercel Cron desligados (todo agendamento fica no
      Actions).
- [x] Nenhum cartão cadastrado. Estourar uma cota do Hobby bloqueia o recurso por cerca de 30 dias
      (503 `DEPLOYMENT_PAUSED` ou 402 `DEPLOYMENT_DISABLED`); não há plataforma reserva (ADR 0039).

## Variáveis de ambiente

- **Config** (não secretas): versionadas em `env.<ambiente>.json`, campo `config`, com o valor e a
  fase (`since`) em que a API passa a lê-las. Antes de cada deploy,
  `node scripts/vercel-env-sync.ts --env <ambiente> [--dry-run]` (F7) as aplica pela API REST como
  env vars não sensíveis (`encrypted`) do ambiente Production, criando ou editando só as que
  mudaram, e falha antes de escrever se faltar alguma Sensitive obrigatória para a fase
  (`requiredFrom` até a F7). Nenhum valor vai para o log. Env vars do projeto fora do JSON ficam
  como estão.
- `GIT_SHA` e `APP_VERSION` não são env vars do projeto (o sync recusa): vão no `environment` do
  `.vc-config.json` da Function, gravados por `scripts/build-vercel-output.ts` a partir do commit e
  da versão do deploy, e por isso ficam dentro do tarball atestado.
- **Sensitive** (write-only): só os nomes ficam aqui, no campo `sensitive`. O mantenedor grava o
  valor pelo dashboard ou com `vercel env add NAME production --sensitive` lendo o valor do stdin
  (nunca na linha de comando). Elas não existem no GitHub e nunca entram no build: o `vercel pull`
  só traz Config e placeholders.
- `LLM_KILL_SWITCH` **não** está nos JSON de propósito: só o job `vercel-usage` (85% de qualquer
  cota) ou o mantenedor o gravam, e um sync de deploy não pode desligá-lo.
- `VERCEL_REGION` é variável de sistema (só em runtime; falta no build com `--prebuilt`). A API exige
  `gru1` em staging e produção.
- Env var só vale em deployment nova. Rotação: atualizar a Sensitive e rodar o `deploy.yml` com
  `phase: redeploy` (`vercel redeploy` da deployment de produção atual, reaproveitando o output
  prebuilt atestado; [runbook de deploy](../../docs/runbooks/deploy.md#rotação-de-sensitive-redeploy)).

## Como o deploy acontece

O Vercel CLI não faz parte do workspace da aplicação: ele vive em `tools/vercel-cli`, um projeto
pnpm isolado com lockfile próprio e as exceções de `trustPolicy` que a Vercel exige (desde ago/2026
ela publica `vercel` e `@vercel/*` sem proveniência SLSA; ADR 0002). Os jobs de deploy instalam
esse projeto com `--frozen-lockfile` e chamam o binário dele. No app, o único pacote da Vercel é
`@vercel/functions` 3.7.6 (a última versão com proveniência), confinado a
`apps/api/src/adapters/out/platform/vercel` pelo dependency-cruiser.

Fluxo do `.github/workflows/deploy.yml` (push em `main` que muda o runtime ou o pipeline →
`tekoia-staging`; tag `v*`, criada pelo `release.yml` → `tekoia`), com `VERCEL_TOKEN`, `VERCEL_ORG_ID` e `VERCEL_PROJECT_ID` do environment
do GitHub. Passo a passo, falhas e rotação no [runbook de deploy](../../docs/runbooks/deploy.md);
rollback no [runbook de rollback](../../docs/runbooks/rollback.md). O job `build` não recebe nenhum
segredo; o job `deploy` verifica o tarball antes de qualquer escrita:

1. `pnpm install --frozen-lockfile`, `pnpm audit --prod` e osv-scanner no commit exato
   (`audit.yml`); na produção, o staging verde para o mesmo SHA (`staging-verified.sh`);
2. sem `vercel pull` nem `vercel build` (ADR 0017): `pnpm --filter @teko/web build` (export
   estático em `apps/web/out`), `pnpm --filter @teko/api build` (tsdown), chunk ids do PostHog e o
   pós-build do web de novo, `pnpm --filter @teko/api --prod deploy --ignore-scripts
   --config.node-linker=hoisted dist/vercel/api-prod` (dependências de produção, sem links
   simbólicos);
3. `node scripts/build-vercel-output.ts` (com `GIT_SHA` e `APP_VERSION`): recria `.vercel/output`
   (Build Output API v3) com o export em `static/`, as rotas da mesma origem no `config.json` (ADR
   0029) e a Function `index` (o `server.mjs` e os chunks que ele importa, e o commit e a versão no
   `environment` do `.vc-config.json`);
4. `node scripts/pack-vercel-output.ts --env production|staging`: tarball determinístico do
   `.vercel/output` (sem `.vercel/.env*` nem `project.json`), com sha256. `--env` é o único
   argumento; o resto é fixo: env vars de `infra/vercel/env.<env>.json`, build no primeiro de
   `.vercel/output` e `apps/api/.vercel/output` que existir, saída em
   `dist/vercel/<env>/output.tgz` e `output.tgz.sha256`, e as saídas `tarball`, `sha256` e
   `bytes` no `GITHUB_OUTPUT`. `gitleaks` e `tar` saem só de diretórios absolutos e protegidos do
   PATH, então o job instala o gitleaks verificado por SHA-256 num diretório que acrescenta ao
   `GITHUB_PATH`;
5. SBOM (syft) e Grype; `actions/attest` do tarball (proveniência e SBOM); artifact
   `vercel-output-<env>`; na produção, antes do deploy, o `neon-rehearsal.yml` (migrações num branch
   efêmero do `teko-prod`);
6. no job `deploy`: sha256 e `gh attestation verify` do tarball (assinado pelo `deploy.yml`, para o
   commit), depois as migrações (`drizzle-kit migrate` na URL direta do owner, com a checagem de
   extensões e `pg_settings`; os roles vêm do runbook
   [`neon-roles.md`](../../docs/runbooks/neon-roles.md)) e, na produção, o `promote-corpus`
   (`cli snapshot promote --lock`);
7. `scripts/vercel-env-sync.ts`, `scripts/vercel-firewall.ts` e o upload dos source maps ao PostHog;
8. extração e `vercel deploy --prebuilt --prod --skip-domain --archive=tgz --meta
   artifactSha256=<sha256> --meta gitSha=$GITHUB_SHA`;
9. smoke da URL única com o bypass de automação (`.github/scripts/deploy-smoke.sh`, que chama o
   `scripts/smoke.ts`);
10. `vercel promote <url>` e o smoke do domínio canônico (no staging, depois o system test); falha
    depois do promote → `vercel promote` da deployment anterior (`vercel rollback` se não houver uma
    conhecida).

O `.vercel/` gerado no CI fica no `.gitignore` e nunca entra em artifact ou release além do
tarball filtrado.

## Como a Function carrega o `server.ts`

O builder zero-config do Fastify não é usado (ADR 0017): no spike F1 (b) ele compilou
`src/server.ts` mantendo os imports `.ts`, e a Function caiu com `ERR_MODULE_NOT_FOUND`. O
`.vercel/output` sai de `scripts/build-vercel-output.ts`:

- Uma Function, `functions/index.func`, com `.vc-config.json` `runtime: "nodejs24.x"`,
  `launcherType: "Nodejs"`, `handler: "server.mjs"` (o bundle do tsdown),
  `supportsResponseStreaming: true` e `maxDuration`; o `node_modules` dela tem só as dependências
  de produção. O `config.json` manda tudo o que não é arquivo estático para ela, com o caminho
  original (as mesmas rotas que o zero-config emitia). A região vem do projeto.
- O launcher `Nodejs` (o mesmo que carregava o `server.js` do zero-config; lido do `@vercel/node`
  29.0.1 da Vercel CLI 65.11.0) troca `http.Server.prototype.listen` por um interceptador que só captura o servidor,
  importa o módulo, espera até 1 s pela captura e então faz o `listen` real numa porta efêmera.
  Por isso o `server.ts` aguarda o boot no topo do módulo, mas não aguarda o `listen` (o teste
  `apps/api/test/integration/server.test.ts` reproduz esse protocolo).

## Risco residual

O SIGTERM no scale-down não apareceu nos logs dos spikes da F1 (retenção curta do Hobby). O teto de
450 ms do encerramento na Vercel cobre o caso. Os demais resultados estão nas ADRs
[0003](../../docs/adr/0003-f1-spikes.md) e
[0017](../../docs/adr/0017-vercel-build-output-tsdown.md).
