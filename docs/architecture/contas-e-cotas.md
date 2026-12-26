# Contas, cotas e guard rails

Custo zero absoluto: só planos gratuitos que **param** ao atingir a cota, 2FA em todas as contas,
nenhum billing ativo e nenhum cartão cadastrado. Os números de uso são estimativas de pior caso,
conferidas pelo `ops.yml`.

## Contas

| Serviço                                                                   | Uso                                                                  | Plano        | Segredos → destino                                                                                                             | Guarda de custo                                                                                 |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| GitHub + App `teko-release-bot` + 2 OAuth apps                            | repositório, CI, Releases (artefatos de ingestão), atestações, login | Free         | chave da App → repositório; OAuth → Sensitive da Vercel                                                                        | —                                                                                               |
| Vercel (projetos `tekoia`, `tekoia-staging`)                              | web estático + API (uma Function Fluid), `gru1`, Git não conectado   | Hobby        | `VERCEL_TOKEN` por environment (o de produção não expira); `VERCEL_USAGE_TOKEN` e `VERCEL_ORG_ID` → `ops`; bypass de automação | uso não comercial; opt-out de Model Training; guarda de 10 em 10 min com kill switch; nunca Pro |
| Neon (`teko-prod`, `teko-staging`, `aws-sa-east-1`, PG18)                 | Postgres                                                             | Free         | URLs por role → environments e Vercel; API keys project-scoped → `ops`, `staging`, `release-rehearsal`                         | CU mínimo, scale-to-zero                                                                        |
| Google AI Studio (`teko-prod`, `teko-staging`, `teko-ci`) + Cloud (OAuth) | Gemini e login Google                                                | free         | chaves → Sensitive da Vercel e environment `evals`                                                                             | sem billing; checagem mensal                                                                    |
| Groq (ZDR ligado)                                                         | fallback e juiz                                                      | Free         | chaves → Vercel e `evals`                                                                                                      | não ativar Dev Tier                                                                             |
| Cloudflare                                                                | Workers AI (BGE-M3 e reranker)                                       | Workers Free | token com escopo Workers AI → Vercel e environments                                                                            | nunca Workers Paid                                                                              |
| Langfuse Cloud (EU)                                                       | traces e custo de LLM                                                | Hobby        | chaves de runtime por projeto → Vercel; um par por projeto para o job `langfuse` → `ops`                                       | sampler com corte em 35k units                                                                  |
| Grafana Cloud                                                             | OTLP direto, alertas e Synthetic Monitoring                          | Free         | endpoint e token OTLP → Vercel; SA token, token do SM e token OTLP de métricas → `ops`                                         | sem spans de health                                                                             |
| PostHog (EU)                                                              | analytics, surveys e Error Tracking (ADR 0037), um projeto só        | Free         | project key → build (vars do GitHub), Vercel e `staging` (source-watch); personal key → deploy (source maps)                   | replay off; erros com teto por página no navegador                                              |
| SonarQube Cloud                                                           | análise informativa de PRs e do branch principal                     | Free (OSS)   | `SONAR_TOKEN` → repositório e Dependabot                                                                                       | —                                                                                               |
| Stryker Dashboard, OpenSSF Best Practices                                 | badge de mutação; selo `passing` (projeto 16550)                     | OSS          | `STRYKER_DASHBOARD_API_KEY` → repositório                                                                                      | —                                                                                               |
| Socket.dev (GitHub App)                                                   | SCA de supply chain no PR                                            | Free (OSS)   | nenhum                                                                                                                         | só o repositório `teko` liberado                                                                |

**Saíram na revisão de 2026-11-12:** Netlify (web e Blobs, ADRs 0029 e 0030), Codecov (o gate é o
threshold do Vitest, ADR 0032), Checkly e UptimeRobot (o Synthetic Monitoring do Grafana cobre).
Os artefatos foram migrados para o GitHub Releases em 2026-11-13 (ADR 0030).

## Vercel Hobby

Cotas mensais da conta, somando `tekoia` e `tekoia-staging`; o Hobby não compra uso extra.
Premissa de pior caso: tetos diários de perguntas e `stream_seconds` atingidos todo dia, 20 s de
stream em média, cerca de 30k chamadas curtas e 150k requests de estático por mês.

| Recurso              | Cota Hobby | Premissa                                                                                                      | Uso esperado/mês        |
| -------------------- | ---------- | ------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Provisioned Memory   | 360 GB-h   | streams (6.000 + 1.500) s/dia × 30 ≈ 62 h; chamadas curtas ≈ 2,5 h; `waitUntil` ≈ 1,5 h; cold starts ≈ 2 h    | cerca de 136 GB-h (38%) |
| Active CPU           | 4 h        | só com código rodando: streams, chamadas curtas e cold starts (até 2,6 s cada, medido); nenhum ping sintético | cerca de 0,9 h (23%)    |
| Invocações           | 1M         | chamadas curtas, streams e o smoke dos deploys; nenhum check sintético; o estático não invoca a Function      | cerca de 45k (5%)       |
| Fast Origin Transfer | 10 GB      | só CDN ↔ Function: cerca de 10 KB por stream e 5 KB por chamada curta                                         | cerca de 0,3 GB (3%)    |
| Fast Data Transfer   | 100 GB     | estático (cerca de 3 GB) + respostas da API                                                                   | cerca de 3,3 GB (3%)    |
| CDN Requests         | 1M         | estático (cerca de 150k) + API (cerca de 70k)                                                                 | cerca de 220k (22%)     |
| Deployment storage   | 10 GB      | cerca de 25 MB por deployment retida (estático + Function), staging a cada push que muda o runtime            | cerca de 1,5 GB (15%)   |
| Spans de tracing     | 1M         | sem `@vercel/otel`; os spans de fetch param com o SDK de OTel no pacote; sobram os de infraestrutura          | sem fonte no Hobby      |
| Deploys              | 100/dia    | um por push no tronco que mude o runtime ou o deploy, e um por release                                        | < 10/dia                |

- **Tráfego negado pelo WAF** (deny, challenge ou rate limit) não conta CDN Requests nem Fast Data
  Transfer, e não invoca a Function.
- O recurso mais apertado é a memória provisionada: esperar o LLM não gasta CPU, mas mantém os
  2 GB da instância cobrando. O teto de `stream_seconds` limita isso na aplicação.
- **Active CPU e cold starts:** cada invocação que acha a instância fria paga o boot inteiro da
  Function (import do bundle, OTel, container e app). Em 2026-11-25 a conta foi desativada por
  passar das 4 h sem usuários reais: os `/healthz` do Synthetic Monitoring a cada 5 min nos dois
  projetos (576 cold starts por dia, 5,2 s de CPU cada na medição local) bastavam. O boot passou a
  carregar sob demanda o que o `/healthz` não usa (2,6 s; mudança `reduce-api-cold-start`, com a
  medição de `scripts/measure-cold-start.ts`).
- **Sem usuários, a automação não gasta CPU** (regra do mantenedor de 2026-12-04, mudança
  `zero-idle-vercel-cpu`): nenhum check sintético invoca a Function (só a landing estática roda), e
  o push em `main` só implanta o staging, com smoke e system test, quando muda o runtime ou o
  pipeline de deploy.
- **Ao estourar:** sem ciclo de cobrança, "na maioria dos casos" o recurso fica bloqueado até
  passarem 30 dias, e a produção responde 503 `DEPLOYMENT_PAUSED` ou, como em 2026-11-25 (Fluid
  Active CPU acima de 4 h), 402 `DEPLOYMENT_DISABLED` em todas as deployments da conta. **A retomada de um projeto
  pausado é manual** (`vercel project resume <projeto>` ou `POST /v1/projects/{id}/unpause`), e o
  runbook `vercel-paused.md` cobre o passo. Spend Management é só do Pro. Os Termos também permitem
  encerrar a conta por exceder limites.

**Guard rails.**

- Tetos na aplicação (perguntas, `stream_seconds`, 100 s por stream, `bodyLimit`) abaixo das cotas,
  e o WAF negando `/api` desconhecido antes de invocar a Function.
- Job `vercel-usage` do `ops.yml` a cada 10 minutos (`scripts/vercel-usage.ts`, environment
  `ops`), em laço de até 5 h dentro de cada run, e cada run dispara o próximo no fim (a corrente),
  porque o agendador do Actions só dispara o cron de 10 min uma ou duas vezes por dia; o cron só
  reinicia a corrente quando ela para. No Hobby não há relatório de uso por API (o `vercel billing usage` e o
  `/v1/billing/charges` respondem 404 `costs_not_found`, sem assinatura), e o `vercel metrics` só
  aceita métricas de invocação de função em janelas iniciadas há até 30 minutos. O job lê com o
  Vercel CLI de `tools/vercel-cli` a janela ainda não contada de CPU ativa, GB-h de duração (limite
  superior da memória provisionada), invocações e Fast Origin Transfer da conta inteira, soma por
  dia num estado no cache do Actions e estima os 30 dias extrapolando as lacunas pela cobertura;
  compara com as cotas fixadas no script (`HOBBY_QUOTAS`) e emite
  `teko_vercel_usage_ratio{resource}`. Fast Data Transfer, CDN Requests, spans e imagens não têm
  fonte no Hobby: só o e-mail de uso da Vercel e a checagem manual. Confiança baixa a média
  ([budget-kill-switch.md](../runbooks/budget-kill-switch.md#fonte)). Fonte que não responde deixa
  o job vermelho e dispara o `teko-ops-job-stale` em 6 h. Credenciais: segredo
  `VERCEL_USAGE_TOKEN` (token com escopo do time Hobby, 90 dias) e variável `VERCEL_ORG_ID` (ID do
  time); sem o token, o job avisa e termina verde.
- 50% e 75%: alerta por e-mail. **85%:** kill switch de geração (`LLM_KILL_SWITCH=true` nos dois
  projetos + redeploy da deployment de produção atual; fica fora do `env.*.json` para um deploy
  seguinte não o desligar). **95%:** além disso, `scripts/vercel-firewall.ts --lockdown on`: a regra
  1 do WAF passa a redirecionar (307, na borda) para a página de aviso `/aviso/` tudo exceto
  `/healthz`, `/api/healthz`, a própria página e o estático dela; a página, bilíngue, diz que o Tekó
  está pausado até a cota se renovar. O job nunca desliga nada sozinho e não repete o redeploy se o
  kill switch já estiver aplicado.
- Exercício e volta pelo `workflow_dispatch` do `ops.yml`: `job: vercel-usage`, `kill_switch`
  (`0.85`, `0.95` ou `release`), `kill_switch_target` (`staging` ou `production`) e `dry_run`
  (runbook [budget-kill-switch.md](../runbooks/budget-kill-switch.md)).
- Nenhuma carga contra a Vercel; nunca uma segunda conta (viola a política de uso justo).

## Neon

100 CU-h por projeto por mês. Metas: produção ≤ 70 e staging ≤ 40, já contando cerca de 0,7 CU-h
do `mark-coverage` diário e até 0,6 CU-h da leitura diária do `coverage-age` (job do `ops.yml`
agendado logo depois do `source-watch`, para pegar o compute ainda acordado). Limite de 1 GB por
projeto: guarda de 800 MB na ingestão, aviso acima de 400 MB no staging. O job `quotas` do
`ops.yml` lê o consumo pela API (`compute_time_seconds` do período, sem acordar o compute) e emite
`teko_neon_compute_hours{project}` e `teko_neon_cu_hours_ratio{project}` (projeção linear do
período sobre as 100 CU-h; alerta acima de 0,7).

5 GB de transferência pública por projeto por mês (o que sai do banco para os clientes; o que entra
não conta), somando Postgres, Object Storage e Neon Functions. Estourar suspende o compute até o
ciclo virar, como as CU-h: foi o que parou o `teko-staging` em 2026-11-18 (5,09 GB no ciclo
iniciado em 2026-11-10, quase tudo das exportações de snapshot com o vetor em texto). Regras:

- nenhum fluxo traz o `embedding` em texto para fora do banco: a ingestão copia o vetor do
  `embedding_cache` para o chunk por SQL, confere o cache só pelas chaves, e a exportação do
  snapshot lê o vetor pelo binário do `halfvec_send` (~2,8 KB por chunk, contra ~12,7 KB do texto);
- a exportação reaproveita o snapshot da mesma versão e migração já gravado no GitHub Releases, e a
  poda do `embedding_cache` só roda quando o run publicou alguma versão;
- o job `quotas` emite `teko_neon_data_transfer_ratio{project}` (`data_transfer_bytes` do período
  sobre 5 GB, sem projeção; alertas em 0,5 e 0,8), e o `ingest.yml` para antes de tocar o banco
  com o staging acima de 0,8, salvo o input `allow_high_transfer`
  ([runbook](../runbooks/neon-suspended.md#transferencia-acima-da-cota)).

## Workers AI

10k neurons por dia na conta, zerados às 00:00 UTC: 8.000 para a ingestão
(`EMBED_NEURON_BUDGET`), 800 para a produção, 200 para o staging e 1.000 de folga. A carga
completa do staging custou cerca de 5 mil neurons; um ingest incremental, centenas.

## GitHub

Releases sem limite de tamanho total, com até 2 GiB por asset e cerca de 1.000 assets por release
(daí os shards). Minutos de Actions ilimitados em repositório público. Os artefatos de ingestão são
públicos: só documentos oficiais, snapshots do corpus e métricas, nunca dado de usuário.

## Demais cotas

- **Gemini free e Groq:** RPD/RPM reais lidos no AI Studio e no Groq (runbook `quotas.md`); 429 é o
  sinal primário, com breaker e fallback.
- **Langfuse Hobby:** 50k units/mês; o sampler corta em 35k projetados.
- **Grafana Cloud Free** (10k séries ativas, 50 GB de logs, 14 dias de retenção, 100k execuções
  de Synthetic Monitoring): os checks usam 2.880 execuções por mês (só a landing, a cada
  15 min; check desligado não conta), e a validação de
  `infra/grafana/` reprova acima de 50 mil. **PostHog Free:** volumes estimados bem abaixo dos
  limites. Os dois conferidos à mão no runbook `quotas.md`.

## Limites que não se leem por API

RPD do Gemini e do Groq e o comportamento do Langfuse ao estourar não são legíveis por API. No
Hobby, o uso da Vercel também não: o `vercel billing usage` não funciona sem assinatura, o
`vercel metrics` só cobre os últimos 30 minutos das métricas de função, e a documentação não diz se
a janela do Hobby é móvel ou mensal. Contorno: leitura acumulada a cada 10 minutos, checagem manual
da Vercel → Usage (os recursos sem fonte), cotas fixadas no script, janela de 30 dias e margens
defensivas.
