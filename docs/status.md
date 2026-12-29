# Status das fases

Atualize este arquivo no PR que fecha cada fase, spike ou pendência. O que cada fase entrega está
no [roteiro](roadmap.md); o desenho, em [`architecture/`](architecture/README.md).

## Resumo

| Fase                                    | Situação                                                      |
| --------------------------------------- | ------------------------------------------------------------- |
| F0 contas e governança                  | concluída em 2026-12-26                                       |
| F1 esqueleto, gates e spikes            | concluída em 2026-11-11                                       |
| F2 domínio de vigência, schema e busca  | concluída em 2026-11-11                                       |
| F3 ingestão C1 e C2, embeddings e watch | fechada em 2026-11-13                                         |
| Revisão antes da F4                     | concluída em 2026-11-13                                       |
| F4 API completa                         | concluída em 2026-11-14                                       |
| F5 frontend completo                    | concluída em 2026-11-15                                       |
| F6 observabilidade                      | concluída em 2026-11-17                                       |
| F7 deploy de staging e produção         | concluída em 2026-12-25 ([provas](#f7-situação))              |
| F8 evals, red team, carga e segurança   | código pronto; geração reprovou, red team a medir ([F8](#f8)) |
| F9 em diante                            | a fazer                                                       |

## F0: contas e governança

Repositório, rulesets, segurança, App de release, environments e Scorecard (7,4) conferidos em
2026-11-11. Os primeiros PRs do Dependabot saíram em 2026-12-26, depois da correção do ruleset
`branch-names` ([ADR 0033](adr/0033-trunk-based.md#correção-de-2026-12-25)). Os jobs rodam às
segundas, às 06:00 de Brasília.

## F1 a F6

O detalhe de cada mudança está em `openspec/changes/archive/` e nas ADRs; aqui fica só o que ainda
importa.

- **F1, esqueleto, gates e spikes** (2026-11-11): resultados dos spikes na
  [ADR 0003](adr/0003-f1-spikes.md). Risco residual: o SIGTERM não foi medido com rigor. OpenSSF Best
  Practices `passing` (projeto 16550), com as release notes `N/A` até a v0.1.0. A análise
  dinâmica pode passar a `Met` com o ZAP da F8 (o mantenedor marca no site).
- **F2, domínio de vigência, schema e busca** (2026-11-11): ADRs [0009](adr/0009-vigencia-bitemporal.md),
  [0010](adr/0010-busca-hibrida-rrf.md) e [0040](adr/0040-roles-do-neon-por-sql.md). Os roles
  `teko_app` e `teko_watch` estão fora do `neon_superuser` nos dois projetos do Neon (conferido em
  2026-12-26).
- **F3, ingestão C1 e C2, embeddings e watch** (2026-11-13): ADRs 0011 e 0025 a 0028. As 36 fontes das
  duas ondas e os Guias de 2021 a 2024 estão publicados; 97,1% das `NotaVigncia` do RCTE e 96,6% das
  do CTE são convertidas, e 9 notas do RCTE e 1 do CTE ficam em revisão
  ([triagem](evals/triagem-notas-pending-2026-11-13.md)).
- **F4, API completa** (2026-11-14): ADRs 0006 a 0008, 0019 e 0034. Desvio aprovado na meta de MRR: o
  holdout ficou em 0,654, contra 0,70 ([registro](evals/mrr-f4-2026-11-14.md) e ADR 0031, adendo).
- **F5, frontend completo** (2026-11-15): [prova do DoD](evals/dod-f5-2026-11-15.md) e
  [ADR 0035](adr/0035-front-da-f5.md). Depois dela entraram o login por e-mail e senha
  ([ADR 0036](adr/0036-login-por-email-e-senha.md)), o redesign, a exclusão de conversas e o chat
  simplificado.

## F6: observabilidade

Concluída em 2026-11-17: [prova do DoD](evals/dod-f6-2026-11-17.md) e ADRs
[0012](adr/0012-langfuse-cloud.md), [0013](adr/0013-otel-2x.md) e
[0037](adr/0037-erros-no-posthog-error-tracking.md). As conferências que pediam tráfego real foram
feitas na [F7](#f7-situação).

<a id="f7-situação"></a>

## F7: deploy de staging e produção

Staging e produção no ar na Vercel desde 2026-11-18 (produção na `v0.1.0-rc.6` desde
2026-12-29, run [52589666541](https://github.com/rafaeldailymartins/teko/actions/runs/52589666541)),
parados de 2026-11-25 a 2026-12-25 pela [desativação da conta](runbooks/vercel-paused.md#registro). Provas do
[DoD](roadmap.md#f7-deploy-de-staging-e-produção):

| Item                                 | Prova                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stream de 90 s                       | spike (b) da F1 ([ADR 0003](adr/0003-f1-spikes.md)), aceito pelo mantenedor em 2026-12-25                                                                                                                                                                                                      |
| 308 dos domínios `teko-api*`         | smoke de cada deploy; conferido de fora em 2026-12-25 nos dois domínios                                                                                                                                                                                                                        |
| Falha simulada com rollback          | [51859164427](https://github.com/rafaeldailymartins/teko/actions/runs/51859164427), 2026-12-25: o domínio voltou à deployment anterior em 12 s; o deploy seguinte ([51860044262](https://github.com/rafaeldailymartins/teko/actions/runs/51860044262)) foi promovido com o system test verde   |
| Promote de deployment mais antiga    | 2026-11-19, na produção: `rc.2` e de volta ao `rc.3`, cerca de 2 s cada (#157)                                                                                                                                                                                                                 |
| Redeploy do tarball de um release    | 2026-12-25, no staging, com o `v0.1.0-rc.3` ([registro](runbooks/deploy.md#redeploy-do-tarball-de-um-release))                                                                                                                                                                                 |
| Cold start com o resume do Neon      | 2026-12-25, `/api/v1/coverage` em produção: p95 de 4,0 s em 20 amostras, uma a cada 9 min (limite de 10 s). 19 ficaram entre 3,1 s e 4,0 s; a outra deu 24,2 s porque o pedido levou 22 s para chegar à Vercel, com a rede do computador ocupada por um envio. O Neon religou o compute nas 20 |
| Atestação                            | 2026-11-19: o sha256 do tarball do `rc.3` é o da `meta.artifactSha256` em produção                                                                                                                                                                                                             |
| Nenhuma Sensitive no output          | gitleaks do pack, em todo deploy                                                                                                                                                                                                                                                               |
| Kill switch no staging               | 2026-11-18 ([registro](runbooks/budget-kill-switch.md#exercício-no-staging-dod-da-f7))                                                                                                                                                                                                         |
| Purge semanal                        | 2026-11-18 por dispatch ([44380274305](https://github.com/rafaeldailymartins/teko/actions/runs/44380274305)) e pelo cron (último em 2026-12-20)                                                                                                                                                |
| System test com passkey              | em todo deploy do staging                                                                                                                                                                                                                                                                      |
| `teko-landing-production`            | ligado; 100% desde a volta da Vercel, em 2026-12-25                                                                                                                                                                                                                                            |
| Mesmo `trace_id` (F6)                | 2026-12-25: pergunta do system test no Tempo e no Langfuse; erro de teste no navegador, no Tempo e no PostHog                                                                                                                                                                                  |
| 100 perguntas, 100 traces (F6)       | [prova local da F6](evals/dod-f6-2026-11-17.md), 100 de 100, aceita pelo mantenedor em 2026-12-25 (o staging tem teto de 50 perguntas por dia)                                                                                                                                                 |
| Source maps (F6)                     | 2026-12-25: os 4 quadros do erro de teste resolvidos para o arquivo e a linha originais                                                                                                                                                                                                        |
| Neon sem aumento (F6)                | nenhum check invoca a Function; o staging gasta cerca de 0,05 CU-h por dia                                                                                                                                                                                                                     |
| Langfuse abaixo de 35k units (F6)    | projeção em 0 em 2026-12-25                                                                                                                                                                                                                                                                    |
| `grafana-apply` e sinais de RAG (F6) | job diário verde; painel com dados do staging em 2026-12-25                                                                                                                                                                                                                                    |

<a id="f8"></a>

## F8: evals de geração, red team, desempenho e segurança

As quatro mudanças entraram em 2026-12-26 ([prova do DoD](evals/dod-f8-2026-12-26.md) e
[ADR 0020](adr/0020-estrategia-de-evals.md)). Carga, ZAP e vulnerabilidades estão medidos. A fase só
fecha com:

- **Geração e red team com o LLM real:** a medição completa de geração reprovou nos três modelos em
  2026-12-27 e, com os defeitos achados nela já corrigidos, de novo em 2026-12-28 (run
  [52366155725](https://github.com/rafaeldailymartins/teko/actions/runs/52366155725)):
  - Flash Lite: citação 0,923 (mínimo 0,95), pelos três casos que a busca da fixture não acha, e
    faithfulness 0,90, no mínimo;
  - Flash: citação 1,00 em só 6 casos, faithfulness 0,667 (mínimo 0,90) e 8 casos sem resposta,
    com a API em 503;
  - Groq: citação 0,50, formato 0,583 e faithfulness 0,60.

  Recusa e data de referência ficaram em 1,00 nos três. Falta decidir o que fazer com os três casos da
  busca, que limitam a citação do Flash Lite a 0,925, e rodar o red team.
- **Revisão dos casos sem resposta** (`apps/api/evals/datasets/sem-resposta.yaml`) pelo mantenedor.
- **Primeira rodada de usabilidade** (SUS), que não é item do DoD.

## Depois da F7

- **Corpus:** a produção está na versão 17 desde 2026-12-25, levada pelo `promote-corpus` do deploy
  ([ADR 0038](adr/0038-release-minimo-da-f7.md)).
- **Cota da Vercel:** a conta Hobby ficou desativada de 2026-11-25 a 2026-12-25 por passar de 4 h de
  Active CPU sem usuários ([registro](runbooks/vercel-paused.md#registro)). Desde então, por regra do
  mantenedor, a automação sozinha não gasta cota gratuita: nenhum check sintético invoca a Function,
  e o staging só é implantado quando muda o runtime ou o pipeline de deploy.
- **Extração de PDF:** desde 2026-12-26 o Docling é o 2.159.1, com a revisão 2 do extrator
  ([ADR 0011](adr/0011-docling-e-parser-rcte.md)). O próximo ingest reextrai todos os PDFs; confira os
  evals no staging antes do PR do lock.
- **Dependências:** resta uma exceção de advisory, a do `pillow`, sem versão corrigida ([ADR 0002](adr/0002-supply-chain-pnpm.md)).
  Pendência: revê-la no `osv-scanner.toml` até 2027-01-25.
