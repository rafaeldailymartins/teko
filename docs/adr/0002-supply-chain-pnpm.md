---

status: accepted
date: 2026-11-10
decision-makers: Rafael Daily Santos Martins
---

# 0002 — Supply chain de dependências com pnpm 12

## Contexto e problema

O Tekó é público, roda em produção sem orçamento para incidentes e tem política de "nenhuma
dependência vulnerável em produção". Ataques recentes ao ecossistema npm vieram de versões
maliciosas publicadas e consumidas em poucas horas, de contas de mantenedores comprometidas
(versões sem a proveniência que as anteriores tinham) e de scripts `postinstall`. Como impedir que
uma dependência assim entre no lockfile ou execute código na instalação, sem travar a
manutenção de um mantenedor solo?

## Fatores de decisão

- Bloqueio no próprio gerenciador de pacotes, local e no CI, sem serviço externo.
- Lockfile legível pelo grafo de dependências do GitHub (Dependabot, dependency-review).
- Exceções raras, exatas (pacote@versão) e justificadas por escrito.

## Opções consideradas

- pnpm 12 com catálogo estrito e as settings de supply chain nativas.
- npm com `overrides` e auditoria no CI.
- Yarn Berry com plugins de política.

## Decisão

Opção escolhida: **pnpm 12.18.0** (`packageManager`), porque concentra num só arquivo
(`pnpm-workspace.yaml`) as políticas de maturidade, proveniência, fontes e scripts de build, todas
aplicadas na resolução.

### Configuração

| Setting              | Valor                 | Efeito                                                                                                                           |
| -------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `catalogMode`        | `strict`              | Só versões do catálogo; qualquer outra faz a instalação falhar                                                                   |
| `savePrefix`         | `''`                  | Versões exatas, sem `^`/`~`                                                                                                      |
| `minimumReleaseAge`  | `10080` (7 dias)      | Versões com menos de 7 dias são recusadas; coerente com o cooldown do Dependabot                                                 |
| `trustPolicy`        | `no-downgrade`        | Falha se a evidência de confiança (trusted publisher, provenance) de uma versão for mais fraca que a de versões publicadas antes |
| `blockExoticSubdeps` | `true`                | Dependências transitivas não podem vir de git nem de URL de tarball                                                              |
| `strictDepBuilds`    | `true`                | Pacote com script de build não revisado faz a instalação falhar                                                                  |
| `allowBuilds`        | allowlist item a item | Nenhum script de dependência roda sem aprovação explícita                                                                        |
| `engineStrict`       | `true`                | Respeita `engines` (Node `>=24.12.0 <25`)                                                                                        |
| `pmOnFail`           | `ignore`              | Não troca de versão do pnpm sozinho                                                                                              |

**Scripts de build negados (`allowBuilds: false`):**

| Pacote            | Motivo                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| `lefthook`        | O `postinstall` só instala os hooks; o script `prepare` da raiz (`lefthook install`) já faz isso explicitamente |
| `@parcel/watcher` | O build só compila do fonte quando falta o binário pré-compilado, que chega como `optionalDependency`           |
| `@swc/core`       | Idem: fallback de compilação; os binários vêm como dependências opcionais por plataforma                        |

**Guarda do lockfile.** `devEngines.packageManager` e `configDependencies` são proibidos, porque
geram um `pnpm-lock.yaml` com dois documentos YAML que o grafo de dependências do GitHub não lê
(o Dependabot fica cego). `scripts/check-lockfile.ts` falha se o lockfile começar com `---`, tiver
qualquer separador de documento ou se o `package.json` declarar essas chaves; roda no pre-commit
(lefthook) e no CI (`pnpm check-lockfile`).

Adendo (2026-11-11): o script não aceita argumentos e verifica sempre a lista fixa
`pnpm-lock.yaml` e `tools/vercel-cli/pnpm-lock.yaml`; nenhum caminho vem da linha de comando. Com
o spike F1 (a), a lista ganhou `tools/netlify-cli/pnpm-lock.yaml`.

### Exceções

| Exceção                                                                    | Detalhe                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Revisão                                                                |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `lefthook` fixado em **2.2.1** (plano: 2.2.2)                              | A 2.2.2 foi publicada **sem** proveniência SLSA, enquanto 2.2.0 e 2.2.1 têm; o `trustPolicy: no-downgrade` a recusa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Subir quando sair uma versão com proveniência                          |
| `@vercel/functions` fixado em **3.7.6**                                    | Última versão com proveniência SLSA; todas as seguintes saíram só com trusted publisher (ver "Vercel" abaixo). Nenhuma exceção no workspace da aplicação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Subir quando a Vercel voltar a publicar com proveniência               |
| `ai` parado na **7.1.9** (2026-12-26)                                      | Da 7.1.10 em diante o `@ai-sdk/gateway` depende de um `@vercel/oidc` 6 sem proveniência. `@ai-sdk/react`, `@ai-sdk/google` e `@ai-sdk/groq` ficam nas versões da mesma base; o Dependabot ignora as seguintes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Projeto isolado `tools/vercel-cli`                                         | O Vercel CLI e seus `@vercel/*` exigem exceções de `trustPolicy`, confinadas a um projeto pnpm à parte (ver "Vercel" abaixo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Remover as exceções quando a Vercel voltar a publicar com proveniência |
| Projeto isolado `tools/netlify-cli`                                        | O Netlify CLI 27.16.2 e a árvore dele (835 pacotes) ficam fora do workspace da aplicação, com duas exceções de versão exata (ver "Netlify" abaixo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | A cada atualização do CLI                                              |
| `@netlify/plugin-nextjs` **5.16.6** no `@teko/web`                         | Sem a declaração, a Netlify instala o plugin sozinha, do npm e sem versão fixa (ver "Netlify" abaixo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Dependabot, com o cooldown de 7 dias                                   |
| `pg` **8.23.1** (F2)                                                       | Nenhum driver Postgres do npm é publicado com proveniência (`pg`, `postgres` 3.4.9/4.0.0 e `@neondatabase/serverless` 1.2.0, conferidos em 2026-11-11). O `pg` é o único com `attachDatabasePool` e `drizzle-orm/node-postgres`; a árvore dele (`pg-pool`, `pg-protocol`, `pg-types`...) também não tem proveniência. O `no-downgrade` aceita pacote que nunca teve                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Quando algum driver passar a publicar com proveniência                 |
| `testcontainers` e `@testcontainers/postgresql` **12.2.1** (F2, só testes) | Sem proveniência. `allowBuilds` nega `ssh2`, `cpu-features` (aceleradores nativos opcionais, com fallback em JS) e `protobufjs` (o postinstall só confere o CLI dele)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | A cada atualização                                                     |
| `yaml` **2.9.1** (F2, só evals e testes)                                   | Sem proveniência, mas já vinha na árvore (promptfoo e outros); declarado para ler o `golden.yaml`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | A cada atualização                                                     |
| `promptfoo` **0.125.1** (F2, só evals)                                     | Tem proveniência SLSA. Na árvore dele: `allowBuilds` nega o `esbuild` (o binário vem por `optionalDependencies`), e dois overrides escopados corrigem achados do `pnpm audit`: `glob` 14.0.3 em `promptfoo>glob` (GHSA de AbortSignal, moderate) e `basic-ftp` 6.2.5 em `get-uri>basic-ftp` (DoS no parser de listagem, high), e `@hono/node-server` 2.1.6 no lugar do 2.1.5 que o promptfoo fixa (GHSA-jpvv-r467-5p4w e GHSA-qv5m-9pm6-hqp3, moderate, desde 2026-11-12); o mesmo `glob` 14.0.3 em `archiver-utils>glob` (via Testcontainers). Opcionais sem uso nas evals e com licença fora da allowlist saem por override (`sharp`, `pdf-parse`, `@aws/bedrock-token-generator`, `@modelcontextprotocol/server-filesystem`); os obrigatórios com licença fora da lista (Artistic-2.0 da família `istextorbinary`, `json-schema`, `json-schema-typed`, `big-integer`) são exceções por pacote no `dependency-review`, cada uma justificada no `security.yml` | Remover os overrides quando o upstream subir as versões                |

### Versões seguradas pela regra de 7 dias (em 2026-11-10)

As versões do plano ainda não tinham 7 dias de publicação na data da instalação; o catálogo usa a
anterior. O Dependabot propõe a subida quando a maturidade for atingida.

| Pacote                                 | Plano   | Catálogo |
| -------------------------------------- | ------- | -------- |
| `@biomejs/biome`                       | 2.6.6   | 2.6.4    |
| `@fission-ai/openspec`                 | 1.17.0  | 1.16.0   |
| `jscpd`                                | 5.4.3   | 5.4.2    |
| `knip`                                 | 6.45.0  | 6.44.1   |
| `type-coverage`                        | 2.31.2  | 2.31.1   |
| `tsdown`                               | 0.23.7  | 0.23.5   |
| `@fastify/cors`                        | 11.4.1  | 11.4.0   |
| `@scalar/fastify-api-reference`        | 1.78.0  | 1.76.4   |
| `next`                                 | 16.4.6  | 16.4.5   |
| `tailwindcss` e `@tailwindcss/postcss` | 4.3.5   | 4.3.4    |
| `next-intl`                            | 4.14.10 | 4.14.9   |
| `steiger`                              | 0.10.0  | 0.9.0    |

O `catalog` do `pnpm-workspace.yaml` é a fonte da verdade das versões: quando o plano de
implementação divergir dele, vale o catálogo, e o plano é corrigido no mesmo PR.

### Vercel: proveniência e o projeto isolado `tools/vercel-cli`

Desde ago/2026, a Vercel publica o pacote `vercel` (CLI) e **todos** os `@vercel/*` por npm
trusted publishing (OIDC do GitHub Actions) **sem** a atestação de proveniência SLSA que as versões
até jul/2026 tinham. Para o `trustPolicy: no-downgrade`, isso é uma regressão de confiança, e ele
recusa as versões novas, como deve.

Evidências (`npm view`, 2026-11-10):

| Versão de `@vercel/functions` | Publicação | Evidência no registro                                                                                     |
| ----------------------------- | ---------- | --------------------------------------------------------------------------------------------------------- |
| 3.7.6                         | 2026-07-24 | `dist.attestations.provenance` com `predicateType` `https://slsa.dev/provenance/v1` + publicação por OIDC |
| 3.7.7                         | 2026-08-03 | publicação por OIDC (`_npmUser` GitHub Actions), **sem** `dist.attestations`                              |
| 3.8.x                         | 2026-08-05 | nenhuma evidência de proveniência                                                                         |
| 3.9.0 em diante (até 3.11.1)  | 2026-08-07 | só trusted publisher, sem proveniência                                                                    |

O stream de dependências também registrou que o id de configuração OIDC do trusted publisher da
Vercel mudou duas vezes nesse intervalo, o que reforça não abrir exceção ampla no código que roda
em produção.

**Decisões:**

- **`@vercel/functions` 3.7.6 no workspace da aplicação**, sem nenhuma exceção de política. A 3.7.6
  exporta `waitUntil`, `attachDatabasePool`, `ipAddress`, `geolocation` e `getContext`, mas **não**
  `getDeadline` (que a documentação atual da Vercel descreve). O prazo da invocação é calculado
  pela API a partir do `maxDuration` configurado ([ADR 0004](0004-vercel-hobby-api.md)). O Biome
  proíbe `@vercel/*` em `src/domain/**` e `src/application/**`: o pacote só aparece em adapters.
- **Vercel CLI 65.11.0 em `tools/vercel-cli`**, um projeto pnpm **isolado** (`packages: []`, lockfile
  próprio, fora do workspace da aplicação), com a mesma política endurecida e só estas exceções:

  | Exceção                                       | Motivo                                                                                                                                                |
  | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `trustPolicyExclude: vercel`, `"@vercel/*"`   | Toda a organização perdeu a proveniência desde ago/2026; o CLI depende de dezenas de `@vercel/*`, então a exceção é por organização, e não por versão |
  | `trustPolicyExclude: undici@5.29.0`           | Linha antiga mantida em paralelo, publicada depois de versões mais novas que têm proveniência; o `no-downgrade` compara por data e a recusa           |
  | `trustPolicyExclude: semver@6.3.1`            | Idem: linha 6.x publicada depois de versões 7.x com proveniência                                                                                      |
  | `allowBuilds: esbuild: false`, `koffi: false` | Os binários pré-compilados chegam como `optionalDependencies`; os scripts só validam ou recompilam                                                    |

  O CLI só roda nos jobs de deploy do GitHub Actions (a partir da F7, com
  `corepack pnpm --dir tools/vercel-cli install --frozen-lockfile` seguido de
  `corepack pnpm --dir tools/vercel-cli exec vercel ...`), nunca no runtime, e não entra no
  `.vercel/output`. Assim, o workspace da aplicação mantém a política estrita com **zero**
  exceções para a Vercel.

### Netlify: `tools/netlify-cli` e o plugin do Next (adendo de 2026-11-11, spike F1 (a))

- **Netlify CLI 27.16.2 em `tools/netlify-cli`**, no mesmo modelo do `tools/vercel-cli`: projeto
  pnpm isolado, lockfile próprio, Dependabot à parte, `pnpm audit --audit-level low` no CI e
  instalado só nos jobs de deploy. A 27.17.0 citada no plano saiu em 2026-11-10 e ainda não tinha 7
  dias; a 27.16.2 (2026-11-02) tem proveniência SLSA. Exceções, todas revisadas no registro:

  | Exceção                                                                                            | Motivo                                                                                                                                                                                                                                                                                                                  |
  | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `trustPolicyExclude: "@netlify/serverless-functions-api@2.24.0"` e `@2.28.1`                       | O pacote teve proveniência só em 2023 (1.3.0 a 1.5.2) e nenhuma versão desde então tem proveniência nem trusted publisher; é um estado antigo, não uma troca recente de publicador. Uma varredura da árvore inteira do CLI (835 nomes) não achou outro rebaixamento                                                     |
  | `allowBuilds`: `esbuild`, `netlify-cli` e `unix-dgram` em `false`                                  | `esbuild` recebe o binário pelas `optionalDependencies`; o `postinstall` do CLI só instala autocomplete no shell e imprime um banner; `unix-dgram` é addon nativa opcional do `hot-shots` (statsd por socket Unix), que o deploy não usa                                                                                |
  | `overrides`: `glob` ^14.0.2 e `minimatch` ^11.0.1                                                  | GHSA-3g3m-2fjr-6pw4 e GHSA-g3hv-75wg-m249 (moderate); cruzam major, como no `tools/vercel-cli`                                                                                                                                                                                                                          |
  | `auditConfig.ignoreGhsas` e `allow-ghsas` do `dependency-review`: GHSA-gcqx-w48m-w2h4              | `deepmerge` 4.3.1 (low) não tem versão corrigida; só o `@netlify/config` o usa, para mesclar o `netlify.toml` do próprio repositório. O grafo de dependências do GitHub o marca como `runtime`, então o `fail-on-scopes: runtime` não basta                                                                             |
  | `overrides`: `sharp` e `@netlify/redirect-matcher` em `"-"`                                        | Licenças fora da allowlist do `dependency-review`: `sharp`/libvips (LGPL-3.0), via `ipx` ← `@netlify/images`, e `@netlify/redirect-matcher` (UNLICENSED), via `@netlify/redirects` ← `@netlify/dev`. Os dois só servem ao `netlify dev`; saem da árvore, como o `next>sharp` da raiz. Build e deploy validados sem eles |
  | `allow-dependencies-licenses` do `dependency-review`: `normalize-package-data` e `spdx-exceptions` | Do núcleo do CLI (`@netlify/build-info`, `@netlify/config`), sem como removê-los. O `normalize-package-data` declara BSD-2-Clause, e a detecção do GitHub acrescenta "BSD-3-Clause AND JSON"; o `spdx-exceptions` (CC-BY-3.0) só contém a lista de dados SPDX                                                           |

- **`@netlify/plugin-nextjs` 5.16.6** (proveniência SLSA, 0 dependências, MIT) no catálogo, como
  devDependency do `@teko/web` e em `[[plugins]]` do `apps/web/netlify.toml`. O spike mostrou que,
  ao detectar o Next, o `netlify build` baixa o plugin do npm sem versão fixa para
  `apps/web/.netlify/plugins` e roda o `onPreBuild` dele, mesmo com `NETLIFY_NEXT_PLUGIN_SKIP`
  (que só desliga a lógica do plugin). Declarado, ele é resolvido do `package.json`
  (`loadedFrom: package.json` no `@netlify/build`), sob esta política; o skip continua desligando
  a lógica. O workflow do spike falha se a pasta de instalação automática aparecer.

### Python (`tools/ingest`)

O uv não tem `trustPolicy`, mas tem cooldown: `exclude-newer` em `[tool.uv]` aceita uma duração
relativa ("friendly", como `1 week` ou `7 days`, ou ISO 8601, como `P7D`), conferida no Context7
`/astral-sh/uv/0.13.5`. A regra do projeto é a mesma do pnpm: **nenhuma versão com menos de 7
dias**. O `pyproject.toml` de `tools/ingest` declara `exclude-newer = "7 days"` (configurado pelo
stream de ingestão), o `uv.lock` é gerado sob essa regra e o CI usa `uv sync --frozen`. Exceções
usam `exclude-newer-package` com a versão exata e justificativa nesta ADR.

### Ferramentas da raiz ligadas à política

- **Hooks pelo `node_modules/.bin`.** O `lefthook.yml` chama `./node_modules/.bin/<binário>` (Biome,
  OpenSpec, turbo) em vez de `pnpm exec`, para funcionar mesmo sem `corepack enable`
  (sem `pnpm` no PATH) e sem resolver nada fora do lockfile.
- **knip em dois modos.** `pnpm knip` roda `knip` (arquivos, exports e dependências não usados,
  incluindo testes) e depois `knip --production --include dependencies,unlisted,unresolved,binaries`,
  que confere só o grafo de produção: dependência de runtime usada apenas em teste, ou não listada,
  falha.
- **Bug do `.gitignore` corrigido.** Um padrão `out/` sem âncora ignorava qualquer diretório
  `out`, inclusive `apps/api/src/adapters/out` (os adapters de saída da arquitetura hexagonal), que
  sumiria do repositório sem aviso. O padrão passou a `/apps/web/out/`, ancorado no export
  estático do Next.

### Avisos conhecidos

- `tsconfck` declara peer `typescript ^5` e recebe a 6.0.2 (alias `typescript` →
  `@typescript/typescript6`). O aviso é inofensivo: o `tsconfck` só lê `tsconfig`, sem depender de
  API removida.

### Consequências

- Bom, porque versões maliciosas recém-publicadas ou sem proveniência não entram no lockfile.
- Bom, porque nenhum código de dependência roda na instalação sem revisão.
- Ruim, porque correções urgentes de segurança podem esbarrar nos 7 dias; nesse caso o
  `pnpm audit --fix` grava `minimumReleaseAgeExclude` com a versão exata, revisada no PR.
- Ruim, porque cada pacote novo com script de build exige uma decisão explícita em `allowBuilds`.

### Confirmação

- `pnpm install --frozen-lockfile` no CI falha diante de qualquer violação.
- `pnpm check-lockfile` no pre-commit e no CI.
- `corepack pnpm --dir tools/vercel-cli install --frozen-lockfile` nos jobs de deploy falha se o
  lockfile isolado do CLI sair da política.
- `uv sync --frozen` no job `python` do `ci.yml`.
- `pnpm audit signatures` no job `lint` do PR; `pnpm audit --prod --audit-level low` (e o dos CLIs
  isolados) e osv-scanner no `audit.yml`, em push, todo dia e nos deploys (ADR 0032);
  dependency-review no `security.yml`, em todo PR.

## Opções descartadas

- **npm com `overrides`**: não tem maturidade mínima, política de proveniência nem allowlist de
  scripts nativas; dependeria de ferramentas externas.
- **Yarn Berry**: políticas via plugins, com mais superfície e menos alinhamento com o Dependabot.

## Mais informações

- Documentação do pnpm 12 (via Context7 `/pnpm/pnpm/v12.15.0`): `trustPolicy`,
  `trustPolicyExclude`, `minimumReleaseAge`, `blockExoticSubdeps`, `allowBuilds`, `catalogMode`.
- Documentação do uv (via Context7 `/astral-sh/uv/0.13.5`): "Dependency cooldowns",
  `exclude-newer` com duração relativa e `exclude-newer-package`.
- Documentação da Vercel (via Context7 `/websites/vercel`): API do pacote `@vercel/functions`.
- Metadados do registro npm (`npm view <pacote>@<versão> --json`, 2026-11-10): `dist.attestations`
  e `_npmUser` de `@vercel/functions` 3.7.5 a 3.11.1 e de `vercel` 65.11.0.
- Mudança OpenSpec `scaffold-monorepo`, capability `dependency-supply-chain`.

## Adendo (2026-11-10): âncora do `out` nas ferramentas de qualidade

O mesmo padrão sem âncora sobrevivia em duas configurações depois da correção do `.gitignore`:
`sonar.exclusions` (`**/out/**`) e o `ignore` do `.jscpd.json`. Os dois tiravam
`apps/api/src/adapters/out` da análise do SonarQube Cloud (issues, cobertura, quality gate) e do
gate de duplicação. Ambos passaram a `apps/web/out/**`. Regra para qualquer ferramenta nova: o
export do Next se exclui pelo caminho completo, nunca por um glob de diretório `out`.

## Adendo (2026-11-11): licenças no dependency-review e remoção do `sharp`

O primeiro run real do PR #1 mostrou duas coisas que a análise local não pegava:

- **`sharp` removido** (`overrides: next>sharp: "-"`). É opcional do Next e só serve à otimização de
  imagens, que o export estático não usa (`images.unoptimized`). Trazia os binários `libvips` sob
  LGPL-3.0.
- **Allowlist de licenças ampliada** com licenças permissivas consolidadas que aparecem nos lockfiles do
  Python e do Vercel CLI: `MIT-CMU` (pillow), `BSL-1.0` (pyclipper) e `CNRI-Python` (regex).
- **Exceções por pacote** (`allow-dependencies-licenses`), em vez de liberar a licença inteira:
  `torch` e `@bytecodealliance/preview2-shim` ("Apache-2.0 WITH LLVM-exception", permissiva, mas sem
  avaliação documentada de `WITH` na action); `typing-extensions` (PSF-2.0 detectada com
  "GPL-1.0-or-later" pelo histórico de licença do Python no texto); `prexit` (WTFPL, permissiva, mas
  vaga). Uma licença nova continua exigindo revisão do CODEOWNER do `.github/`.

## Adendo (2026-11-12): CI enxuto ([ADR 0032](0032-gates-e-ferramentas-enxutos.md))

- **Sem `trustPolicyExclude` no workspace da aplicação.** O Steiger saiu (o web deixa o
  Feature-Sliced Design), e com ele a única exceção, `chokidar@4.0.3`. A linha da tabela de
  versões seguradas em 2026-11-10 fica como registro histórico.
- **Sem commitlint.** O hook `commit-msg` saiu; tipos e escopos ficam em `.github/commit-types.json`,
  lido pelo check `pr-title`, e o DCO é conferido pelo check `dco`. Saem `@commitlint/cli` e
  `@commitlint/config-conventional` do catálogo.
- **`pnpm audit` fora do PR.** Os advisories são conferidos pelo `audit.yml` (push, todo dia e, na
  F7, antes de cada deploy); no PR ficam o `dependency-review` e o `pnpm audit signatures`.
- **Sem `pip-audit`.** O osv-scanner já audita o `uv.lock` inteiro; ele também saiu do PR e roda
  no `audit.yml`, junto com o `pnpm audit`.

## Adendo (2026-11-12): mesma origem na Vercel ([ADR 0029](0029-web-e-api-na-mesma-origem.md))

- **Sai o `tools/netlify-cli`** com as exceções dele: `trustPolicyExclude` do
  `@netlify/serverless-functions-api`, os `allowBuilds`, os `overrides` de `sharp` e
  `@netlify/redirect-matcher`, o `ignoreGhsas`/`allow-ghsas` do `deepmerge` (GHSA-gcqx-w48m-w2h4) e
  as licenças de `normalize-package-data` e `spdx-exceptions` no `dependency-review`. O
  `check-lockfile`, o Dependabot, o `audit.yml` e o `pnpm verify:audit` ficam só com o
  `tools/vercel-cli`.
- **Sai o `@netlify/plugin-nextjs`** do catálogo e do `@teko/web`: o export vai para o `static/`
  do `.vercel/output`, sem build da Netlify.
- **Sai o `@fastify/cors`** (o stream deixou de ser cross-origin) e **entra o `@fastify/static`
  10.1.10** (proveniência SLSA, MIT; dependências `@fastify/send`, `@fastify/accept-negotiator`,
  `content-disposition` e `mime`, aceitas pelo `trustPolicy: no-downgrade`), usado só pelo Plano B.
- O `@netlify/blobs` fica até a etapa C2 da [ADR 0030](0030-artefatos-no-github-releases.md).

## Adendo (2026-11-16): OpenTelemetry da API (`add-otel-telemetry`, F6)

- **Entram no catálogo**, todos com proveniência SLSA e licença da allowlist (Apache-2.0; MIT no
  `@fastify/otel`): `@opentelemetry/api` **1.10.0**, `@opentelemetry/sdk-trace-node`,
  `@opentelemetry/sdk-metrics` e `@opentelemetry/resources` **2.12.1**, `@opentelemetry/api-logs`,
  `@opentelemetry/sdk-logs` e os três `@opentelemetry/exporter-*-otlp-http` **0.223.1**,
  `@opentelemetry/semantic-conventions` **1.45.0** e `@fastify/otel` **0.21.4**. Nenhuma exceção de
  política.
- **Linha 2.x, não a 3.** O `@fastify/otel` 1.x já exige `@opentelemetry/core` 3: por isso o
  0.21.4 (última da linha 2). O 0.223.2 (2026-11-12) ainda não tinha 7 dias. A linha 3 espera o
  Langfuse (ignore de major no Dependabot).
- **`@opentelemetry/api` 1.10.0 com o SDK 2.12, que declara `< 1.10`.** A 1.10.0 já estava na árvore
  (Next e promptfoo, com o mesmo aviso de peer do SDK 2.12.0 do promptfoo). Uma 1.9.x só na API
  criava uma segunda variante de peer do `vitest` e o `@fast-check/vitest` deixava de achar a suíte.
  A API é compatível dentro da major 1, e o Tekó só usa interfaces anteriores à 1.10; os testes do SDK
  (traces, métricas, logs e o `@fastify/otel`) rodam sobre essa combinação.
- Na árvore, o `@opentelemetry/instrumentation` (base do `@fastify/otel`) traz
  `require-in-the-middle` e `import-in-the-middle` (com proveniência) e dois pacotes pequenos sem
  proveniência que nunca a tiveram (`module-details-from-path` 1.0.4 e `cjs-module-lexer`), aceitos
  pelo `no-downgrade`. Nenhum hook de módulo é ligado: o `@fastify/otel` entra como plugin
  explícito (`init()` vazio).

## Adendo (2026-11-17): PostHog Error Tracking (`add-error-tracking`, F6, [ADR 0037](0037-erros-no-posthog-error-tracking.md))

- **Entra no catálogo** o `posthog-node` **5.67.0** (MIT, com proveniência SLSA; 5.68+ tinha menos de
  7 dias), só na API e só em `src/adapters/out/error-reporting` (regra no dependency-cruiser). Na
  árvore, o `@posthog/core` 1.67.0 e o `@posthog/types` 1.423.0, os dois MIT e com proveniência.
  Nenhuma exceção de política.
- **`tools/posthog-cli`**, projeto pnpm isolado como o `tools/vercel-cli` (lockfile, auditoria e
  Dependabot próprios; `check-lockfile` e `verify:audit` cobrem os dois), com o `@posthog/cli`
  **0.19.0** (MIT, com proveniência; 0.19.1+ tinha menos de 7 dias). O pacote do npm é um
  instalador do cargo-dist: o `postinstall` baixaria o binário de `releases.posthog.com` sem conferir
  checksum. Ele fica desligado (`allowBuilds: false`), e o `tools/posthog-cli/install-binary.mjs`
  baixa o mesmo artefato do GitHub Releases do PostHog e só o extrai se o sha256 bater com o
  fixado (o `digest` que o GitHub publica para o asset; Linux x64 e Windows x64). Subir a versão
  exige atualizar os hashes no mesmo PR; o script falha com a versão errada.

## Adendo (2026-11-17): Langfuse da API (`add-llm-tracing-langfuse`, F6, [ADR 0012](0012-langfuse-cloud.md))

- **Entram no catálogo** `@langfuse/otel` e `@langfuse/tracing` **6.1.1** (2026-11-03), MIT, com
  proveniência SLSA; na árvore, o `@langfuse/core` 6.1.1 (MIT, com proveniência). Nenhuma exceção de
  política. Os peers (`@opentelemetry/api` ^1.9, `@opentelemetry/core` e `sdk-trace-base` ^2.0.1,
  `otlp-exporter-base` e `exporter-trace-otlp-http` < 0.300) resolvem nas mesmas 2.12.1 e 0.223.1 do
  catálogo, sem segunda cópia do OTel.
- **Fica de fora o `@langfuse/client`:** ele depende do `mustache` 4.2.0, publicado sem
  proveniência. Score, annotation queue e apagamento usam a API pública do Langfuse por `fetch`.
- A linha 3 do OTel continua bloqueada no Dependabot até o Langfuse suportá-la; o grupo `langfuse`
  do Dependabot já existia.

## Adendo (2026-11-17): exceção do `picomatch` (GHSA-fc5q-39xc-vjpf)

- **O advisory:** o GHSA-fc5q-39xc-vjpf (high) é um ReDoS no `picomatch` <=4.0.7: um glob com
  extglob repetido de um ramo só, como `+(*)`, trava o event loop. Ele entrou no banco do GitHub e
  passou a reprovar o `audit.yml` na `main` a partir de 2026-11-17. Não há versão corrigida, então
  override não resolve.
- **Por que não é explorável aqui:** o ataque exige que o atacante escolha o padrão do glob, e nos
  três caminhos do Tekó o padrão vem sempre do próprio código:
  - `next-intl > @parcel/watcher`: o vigia de arquivos do extrator de mensagens, que só roda no build
    (o web é export estático);
  - `knip > tinyglobby > fdir` e outros globbers de desenvolvimento;
  - no `tools/vercel-cli`, `@vercel/static-build > ts-morph > fast-glob > micromatch`, que o deploy
    `--prebuilt` nem usa.
- **A exceção:** o id fica em `audit.ignore` no `pnpm-workspace.yaml` da raiz e no do
  `tools/vercel-cli`, com o motivo em comentário. No `osv-scanner.toml` da raiz, fica com
  `ignoreUntil = 2026-12-17`, para o osv-scanner voltar a reprovar sozinho e a exceção ser revista.
  O precedente é o do `deepmerge` (GHSA-gcqx-w48m-w2h4).
- **Saída:** quando o `picomatch` publicar a correção, a versão nova entra pelo lockfile (ou por
  override) e o id sai dos três arquivos.

## Adendo (2026-12-04): correções de segurança antes dos 7 dias

- **O gatilho:** o `audit.yml` e o job `audit` do deploy passaram a reprovar a `main` com advisories
  novos. Na raiz: `cross-spawn` (crítico, via `@vercel/functions` em produção), `ws`, `minimatch`,
  `dompurify`, `engine.io`, `fast-xml-parser`, `mongoose` e `glob`. No `tools/vercel-cli`:
  `cross-spawn`, `minimatch`, `glob` e 18 advisories do `tar` <8. O Dependabot não resolve
  (`security_update_not_possible`), porque todos são transitivos.
- **A correção:** overrides com a versão exata corrigida, como os anteriores. A maioria já tinha mais
  de 7 dias, mas duas não tinham: o `cross-spawn` 7.1 (a 7.1.0 é de 2026-11-28) e o `tar` 8, cuja
  primeira versão é de 2026-11-28. Seguindo a regra das Consequências acima, as duas entraram em
  `minimumReleaseAgeExclude` por versão exata (`cross-spawn@7.1.2` nos dois workspaces e `tar@8.0.5`
  no `tools/vercel-cli`). O `cross-spawn` foi para a 7.1.2, e não para a 7.1.0, porque no mesmo dia
  saiu o GHSA-w3gc-668g-rf8f (high, injeção de comando no Windows), corrigido na 7.1.1. Pelo mesmo
  motivo, o `minimatch` foi para a 11.0.10 (GHSA-3924-r96c-gp9w, low, até a 11.0.9), que também entrou
  na exceção nos dois workspaces. O Dependabot também ignora o `minimumReleaseAge` em security updates. A
  sintaxe por versão exata foi conferida no Context7 (`/pnpm/pnpm.io`, pnpm 10.19+).
- **O `tar` 8 cruza major:** o `@mapbox/node-pre-gyp` (via `@vercel/nft`) pede `^7`. O pipeline faz
  `vercel deploy --prebuilt`, sem `vercel build`, então nem o `nft` nem o `node-pre-gyp` rodam. Ainda
  assim, o `node-pre-gyp` carrega com o `tar` 8.0.5, e o `vercel --version` funciona.
- **Saída:** as exceções saem do `minimumReleaseAgeExclude` assim que a versão completar 7 dias
  (`cross-spawn` em 2026-12-06, `minimatch` em 2026-12-07, `tar` em 2026-12-09). Os overrides saem quando o pacote que puxa a
  dependência trouxer a versão corrigida.

## Adendo (2026-12-25): advisories de dezembro e fim das exceções de idade

- **Exceções de idade encerradas:** `cross-spawn@7.1.2`, `minimatch@11.0.10` e `tar@8.0.5` passaram
  de 7 dias, e o `minimumReleaseAgeExclude` saiu dos dois workspaces.
- **Advisories novos, todos com correção de mais de 7 dias.** Na raiz, por override: `mongodb`
  7.9.1 (crítico), `vite` 8.3.8 (crítico, só testes), `domutils` 4.1.2 e `parse5` 8.1.1 (high),
  `semver` 7.8.6 (moderate) e `hono` 4.13.26 (low). No `tools/vercel-cli`: `semver` 6.3.2 e 7.8.6; com a
  6.3.2, que tem proveniência, a exceção do `semver@6.3.1` no `trustPolicyExclude` também saiu.
- **Python:** `filelock` 4.6.2 e `transformers` 5.27.1 (high, no `transformers serve`, que o Tekó não
  usa). O `transformers` 5.25+ pede o `huggingface-hub` 2, que cruza major.
- **`picomatch` (GHSA-fc5q-39xc-vjpf):** o advisory foi retirado em 2026-11-18 por não ser falha de
  segurança. A exceção do adendo de 2026-11-17 saiu do `audit.ignore` e do `osv-scanner.toml`.
- **`pillow` (GHSA-rr9w-vmjp-9cg9, moderate):** sem versão corrigida. O `ImageMath` derruba o processo
  ao dividir `INT32_MIN` por -1. O `pillow` só entra pelo Docling, no job `extract`, que lê
  documentos das fontes oficiais, e a busca de código nas organizações do Docling e da Hugging Face
  não achou uso do `ImageMath`. Exceção no `osv-scanner.toml` até 2027-01-25. O `audit.yml`
  passa `--config=osv-scanner.toml`: sem isso o osv-scanner só lê a configuração da pasta de cada
  lockfile, e a exceção da raiz não vale para o `tools/ingest/uv.lock` (Context7:
  `/google/osv-scanner`).

## Adendo (2026-12-29): `tar` 8.1.12

O GHSA-9pfw-68pj-348w (low, publicado em 2026-12-29) atinge o `tar` até a 8.1.2 e reprovou o
osv-scanner do `audit.yml` na `main`. Na raiz, o override vai da 8.0.5 para a 8.1.12, de 2026-12-21:
tem mais de 7 dias, a mesma licença e proveniência. O pacote só entra por `@fission-ai/openspec` >
`skills`, em desenvolvimento. O `tools/vercel-cli` não muda: o CLI 69 não traz mais o `tar`.

## Revisão (2026-11-18): sem Plano B ([ADR 0039](0039-sem-plano-b-no-render.md))

O `@fastify/static`, que só o Plano B usava, saiu do `apps/api/package.json` e do catálogo.
