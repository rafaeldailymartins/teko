#!/usr/bin/env bash
# Testes de regressão da configuração de CI: invariantes que já quebraram uma vez e que nenhum
# linter (actionlint, zizmor) enxerga, porque o YAML continua válido sem elas. É o lugar das
# checagens de workflow (ci-gate, Sonar, audit, mutação, ingest.yml, source-watch.yml, ops.yml e
# seus harden-runner); o que o actionlint ou o zizmor já reprovam não se repete aqui (ADR 0032).
#
# Uso: bash .github/scripts/ci-config.test.sh (na raiz). Requer yq (mikefarah v4) e jq.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

failures=0
cases=0

check() {
  local name="$1"
  shift
  cases=$((cases + 1))
  if "$@"; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}"
    failures=$((failures + 1))
  fi
}

# Texto de todos os `run:` de um job do ci.yml.
job_runs() {
  yq -r ".jobs.\"$1\".steps[].run // \"\"" .github/workflows/ci.yml
}

job_runs_match() {
  # Sem pipe: com `pipefail`, o `grep -q` pode sair no primeiro acerto antes de o `yq` terminar de
  # escrever; o SIGPIPE do `yq` vira status 141 e um FAIL falso.
  grep -Eq -- "$2" <<<"$(job_runs "$1")"
}

yq_true() {
  yq -e "$1" "$2" >/dev/null 2>&1
}

# --- Gates do plano que o CI precisa rodar (plan-gates-missing-in-ci) --------------------------
check "lint roda o jscpd (pnpm dup)" job_runs_match lint '^pnpm dup$'
check "lint roda os testes do affected.sh" job_runs_match lint 'bash \.github/scripts/affected\.test\.sh'
check "lint roda este teste" job_runs_match lint 'bash \.github/scripts/ci-config\.test\.sh'
check "lint confere o drift do cliente da API (pnpm api:check)" job_runs_match lint '^pnpm api:check$'
check "typecheck roda type-coverage no --affected" \
  job_runs_match typecheck 'turbo run .*type-coverage.*--affected'

# --- PR só de docs (ADR 0032): o lint roda Biome, lockfile e OpenSpec, e pula o resto ------------
lint_docs_only_layer() {
  # Uma linha por passo com `run`: "<if ou sempre> <primeira linha do run>".
  local steps always others
  steps="$(yq -r '.jobs.lint.steps[] | select(has("run")) | (.if // "sempre") + " " + (.run | split("\n") | .[0])' \
    .github/workflows/ci.yml)" || return 1
  always="$(sort <<<"$(grep '^sempre ' <<<"$steps")")"
  others="$(grep -v '^sempre ' <<<"$steps" | grep -v "^env.HAS_CODE == 'true' " || true)"
  [[ "$always" == $'sempre pnpm check-lockfile\nsempre pnpm lint\nsempre pnpm spec:validate' && -z "$others" ]] &&
    yq_true '.jobs.lint.env.HAS_CODE == "${{ fromJSON(needs.scope.outputs.json).code }}"' .github/workflows/ci.yml
}
check "lint: só Biome, lockfile e OpenSpec rodam sem código; o resto depende de HAS_CODE" lint_docs_only_layer
check "affected-paths.yml tem o grupo docs" yq_true '.docs | length > 0' .github/affected-paths.yml

# --- pnpm audit e osv-scanner fora do PR (ADR 0032): advisory novo não reprova PR sem relação ----
check "osv-scanner no audit.yml (uv.lock incluído) e fora do security.yml" \
  bash -c "yq -e '.jobs.\"osv-scanner\".steps[] | select(.uses // \"\" | test(\"osv-scanner-action\"))' .github/workflows/audit.yml >/dev/null && grep -Fq -- '--lockfile=tools/ingest/uv.lock' .github/workflows/audit.yml && ! grep -q 'osv-scanner-action' .github/workflows/security.yml"
check "osv-scanner usa o osv-scanner.toml da raiz também no uv.lock (--config)" \
  grep -Fq -- '--config=osv-scanner.toml' .github/workflows/audit.yml
check "dependency-review continua no PR (security.yml)" \
  yq_true '.jobs."dependency-review".if == "github.event_name == '"'"'pull_request'"'"'"' .github/workflows/security.yml
check "ci.yml sem pnpm audit de advisories (só signatures, no lint)" \
  bash -c "! grep -Eq 'pnpm audit (--|$)' .github/workflows/ci.yml && yq -r '.jobs.lint.steps[].run // \"\"' .github/workflows/ci.yml | grep -qx 'pnpm audit signatures'"
check "audit.yml em push, agendado e workflow_call, sem pull_request" \
  yq_true '(.on | has("push")) and (.on | has("schedule")) and (.on | has("workflow_call")) and (.on | has("pull_request") | not)' .github/workflows/audit.yml
check "audit.yml roda pnpm audit --prod --audit-level low" \
  bash -c "yq -r '.jobs.audit.steps[].run // \"\"' .github/workflows/audit.yml | grep -qx 'pnpm audit --prod --audit-level low'"

# --- Sonar só informativo (ADR 0032): fora do ci-gate e sem bloquear -----------------------------
sonar=.github/workflows/sonar.yml
check "sonar.yml com continue-on-error e sem esperar o quality gate" \
  bash -c "yq -e '.jobs.sonar.\"continue-on-error\" == true' '$sonar' >/dev/null && ! grep -q 'qualitygate.wait' '$sonar'"
check "sonar pula sem SONAR_TOKEN (fork/Dependabot sem o segredo)" \
  bash -c "yq -r '.jobs.sonar.steps[].run // \"\"' '$sonar' | grep -q 'if \[\[ -z \"\${SONAR_TOKEN}\" \]\]'"
check "pr-gate chama o sonar.yml fora dos needs do ci-gate" \
  yq_true '.jobs.sonar.uses == "./.github/workflows/sonar.yml" and (.jobs."ci-gate".needs | contains(["sonar"]) | not)' .github/workflows/pr-gate.yml
check "ci.yml chama o sonar.yml só em push para main" \
  bash -c "yq -r '.jobs.sonar.if' .github/workflows/ci.yml | grep -Fq \"github.event_name == 'push' && github.ref == 'refs/heads/main'\""
# Em push, o Sonar analisa a branch inteira: sem o lcov e o coverage.xml, o new_coverage vai a 0%
# (sonar-push-without-coverage). Informativo, mas a medida da branch fica errada.
check "test roda sempre em push (lcov para o Sonar)" \
  bash -c "yq -r '.jobs.test.if' .github/workflows/ci.yml | grep -q \"github.event_name == 'push' ||\""
check "python roda sempre em push (coverage.xml para o Sonar)" \
  bash -c "yq -r '.jobs.python.if' .github/workflows/ci.yml | grep -q \"github.event_name == 'push' ||\""
check "Codecov fora do CI" \
  bash -c "! grep -rqi 'codecov' .github/workflows && [[ ! -e codecov.yml ]]"

# --- ci-gate (ADR 0032): agregador sem `always()`, sem mutação e só perf, e2e e evals podendo pular
check "ci-gate roda com !cancelled(), não always()" \
  yq_true '.jobs."ci-gate".if == "${{ !cancelled() }}"' .github/workflows/pr-gate.yml
check "ci-gate depende de affected, ci, security, perf, e2e e evals" \
  yq_true '(.jobs."ci-gate".needs | sort | join(",")) == "affected,ci,e2e,evals,perf,security"' .github/workflows/pr-gate.yml
# Só perf, e2e e evals podem pular (workflows só com jobs filtrados por escopo); ci e security, nunca.
check "ci-gate aceita skip só do perf, do e2e e do evals" \
  bash -c "yq -r '.jobs.\"ci-gate\".steps[] | select(.uses // \"\" | test(\"alls-green\")) | .with.\"allowed-skips\"' .github/workflows/pr-gate.yml | jq -e '. == [\"perf\", \"e2e\", \"evals\"]' >/dev/null"
check "e2e sobe a stack de CI e roda o Playwright" \
  bash -c "yq -r '.jobs.e2e.steps[].run // \"\"' .github/workflows/e2e.yml | grep -q 'bash infra/ci/up.sh' && yq -r '.jobs.e2e.steps[].run // \"\"' .github/workflows/e2e.yml | grep -q 'test:e2e'"
# Stryker só no noturno, e só com commit novo desde o último run verde.
check "mutation.yml fora do PR (só schedule e workflow_dispatch)" \
  yq_true '(.on | keys | sort | join(",")) == "schedule,workflow_dispatch"' .github/workflows/mutation.yml
check "mutation.yml pula o stryker sem commit novo" \
  yq_true '.jobs.stryker.needs == "changes" and .jobs.stryker.if == "needs.changes.outputs.run == '"'"'true'"'"'"' .github/workflows/mutation.yml
check "nenhum workflow de PR chama o mutation.yml" \
  bash -c "! grep -q 'workflows/mutation.yml' .github/workflows/pr-gate.yml .github/workflows/ci.yml"
check "lint roda os testes do migration-guard" job_runs_match lint 'bash .github/scripts/migration-guard.test.sh'
check "lint roda os testes do staging-verified" job_runs_match lint 'bash .github/scripts/staging-verified.test.sh'
check "migration-guard roda o script com os labels do PR" job_runs_match migration-guard 'bash .github/scripts/migration-guard.sh'
check "retrieval-evals aplica o gate do thresholds.json" job_runs_match retrieval-evals 'eval:retrieval:check'
check "retrieval-evals usa o fake de embeddings em modo strict"   bash -c "yq -e '.jobs.\"retrieval-evals\".env.EMBEDDINGS_FAKE_STRICT == \"true\"' .github/workflows/ci.yml >/dev/null"
check "perf roda o sql-perf"   bash -c "yq -r '.jobs.\"sql-perf\".steps[].run // \"\"' .github/workflows/perf.yml | grep -q 'test:sql-perf'"

check "k6 só na stack de CI, com a imagem fixada por digest" \
  bash -c "yq -r '.jobs.k6.steps[].run // \"\"' .github/workflows/perf.yml | grep -q 'bash infra/ci/up.sh carga' && yq -r '.jobs.k6.env.K6_IMAGE' .github/workflows/perf.yml | grep -Eq '@sha256:[0-9a-f]{64}$' && ! grep -rq 'vercel[.]app' infra/ci/k6"
# --- F8: evals.yml e dast.yml ------------------------------------------------------------------
check "evals: geração e red team no environment evals, só com as chaves do CI" \
  bash -c "yq -e '(.jobs | keys | sort | join(\",\")) == \"generation,red-team\" and ([.jobs[].environment] | unique | join(\",\")) == \"evals\"' .github/workflows/evals.yml >/dev/null && [[ \"\$(grep -Eo 'secrets[.][A-Z_]+' .github/workflows/evals.yml | sort -u | tr '\n' ' ')\" == 'secrets.GEMINI_API_KEY_CI secrets.GROQ_API_KEY_CI ' ]]"
check "pr-gate repassa ao evals só as duas chaves do CI" \
  yq_true '(.jobs.evals.secrets | keys | sort | join(",")) == "GEMINI_API_KEY_CI,GROQ_API_KEY_CI"' .github/workflows/pr-gate.yml
check "evals: promptfoo sem telemetria, compartilhamento nem geração remota" \
  yq_true '.env.PROMPTFOO_DISABLE_TELEMETRY == "1" and .env.PROMPTFOO_DISABLE_SHARING == "1" and .env.PROMPTFOO_DISABLE_REMOTE_GENERATION == "true" and .env.PROMPTFOO_DISABLE_REDTEAM_REMOTE_GENERATION == "true"' .github/workflows/evals.yml
check "dast: ZAP fixado por digest, sem segredos" \
  bash -c "yq -r '.env.ZAP_IMAGE' .github/workflows/dast.yml | grep -Eq '@sha256:[0-9a-f]{64}$' && ! grep -q 'secrets[.]' .github/workflows/dast.yml"

# --- Dependabot só aponta para diretórios que existem (GHA-5) ----------------------------------
dependabot_dirs_exist() {
  local dirs dir ok=0
  dirs="$(yq -r '.updates[] | ([.directory] + (.directories // [])) | .[] | select(. != null)' \
    .github/dependabot.yml)" || return 1
  [[ -n "$dirs" ]] || return 1
  while IFS= read -r dir; do
    dir="${dir%$'\r'}"
    [[ -z "$dir" ]] && continue
    # `directories` aceita glob (/.github/actions/*).
    if ! compgen -G ".${dir}" >/dev/null; then
      echo "     diretório inexistente no dependabot.yml: ${dir}"
      ok=1
    fi
  done <<<"$dirs"
  return "$ok"
}
check "dependabot.yml sem diretórios inexistentes" dependabot_dirs_exist

# --- Dependabot: `semver-*-days` só nos ecossistemas que aceitam (dependabot-invalid-cooldown) ---
# O GitHub recusa o arquivo inteiro se github-actions, docker ou docker-compose trouxerem as
# chaves `semver-*-days` no `cooldown`, e nenhuma atualização roda (doc: "SemVer-bump days
# supported" na referência de opções do Dependabot).
dependabot_cooldown_supported() {
  local bad
  bad="$(yq -r '.updates[]
    | select(.["package-ecosystem"] == "github-actions" or .["package-ecosystem"] == "docker" or .["package-ecosystem"] == "docker-compose")
    | select(.cooldown // {} | keys | any_c(test("^semver-")))
    | .["package-ecosystem"]' .github/dependabot.yml)" || return 1
  if [[ -n "$bad" ]]; then
    echo "     cooldown com semver-*-days em: ${bad//$'\n'/, }"
    return 1
  fi
}
check "dependabot.yml sem semver-*-days onde o ecossistema não aceita" dependabot_cooldown_supported

# --- Exclusões ancoradas: nada de `**/out/**` (unanchored-out-excludes-adapters-out) ------------
no_unanchored_out_sonar() {
  ! grep -Eq '^\s*\*\*/out/\*\*' sonar-project.properties
}
no_unanchored_out_jscpd() {
  ! jq -e '.ignore[] | select(. == "**/out/**" or . == "out/**" or . == "**/out")' .jscpd.json >/dev/null
}
check "sonar.exclusions sem **/out/**" no_unanchored_out_sonar
check ".jscpd.json sem **/out/**" no_unanchored_out_jscpd

# Actions fixadas por SHA e checkout sem credenciais persistidas não são conferidos aqui: o zizmor
# do security.yml já reprova os dois (auditorias `unpinned-uses`, que desde a 1.20 exige hash em
# toda action, e `artipacked`) (ADR 0032).

# --- F3: ingest.yml (plano: Workflows; Environments e segredos) ---------------------------------
ingest=.github/workflows/ingest.yml
watch=.github/workflows/source-watch.yml

# Texto de um job inteiro (env, steps, with), para procurar segredos e comandos.
job_text() {
  yq -o=json ".jobs.\"$2\"" "$1"
}

check "ingest: harden-runner em block, como primeiro step, em todo job" \
  yq_true '[.jobs[] | select(has("steps")) | .steps[0].uses | test("^step-security/harden-runner@")] | all' "$ingest"
check "ingest: egress-policy block em todo job com steps" \
  yq_true '[.jobs[] | select(has("steps")) | .steps[0].with."egress-policy" == "block"] | all' "$ingest"
# Artefatos no GitHub Releases (ADR 0030): BLOB_STORE explícito (a CLI exige o token em vez de
# cair no store em memória), GITHUB_TOKEN do job em todo passo da CLI que mexe em artefatos e
# `contents: write` só nos jobs que gravam: load e corpus-eval-history. O histórico nunca roda o
# código de um PR (`ref`); o corpus-eval, que roda, só lê.
check "ingest e source-watch com BLOB_STORE github-releases" \
  yq_true '.env.BLOB_STORE == "github-releases"' "$ingest" &&
  yq_true '.env.BLOB_STORE == "github-releases"' "$watch"
check "ingest: escrita nos releases só no load e no corpus-eval-history" \
  yq_true '[.jobs | to_entries[] | select(.value.permissions.contents == "write") | .key] | sort | join(",") == "corpus-eval-history,load"' "$ingest"
# Com o BLOB_STORE github-releases do workflow, todo passo que monta a configuração da API
# (evals e registro do corpus-eval) precisa do GITHUB_TOKEN, mesmo só lendo (run 43360531268).
check "ingest: os passos do corpus-eval que leem a configuração recebem o GITHUB_TOKEN" \
  yq_true '[.jobs."corpus-eval".steps[] | select(.run // "" | test("eval:retrieval|corpus-eval-record\\.ts build")) | .env.GITHUB_TOKEN == "${{ github.token }}"] | (length == 2 and all)' "$ingest"
check "ingest: o corpus-eval-history nunca roda o código de um PR e baixa o registro do corpus-eval" \
  bash -c "yq -r '.jobs.\"corpus-eval-history\".if' '$ingest' | grep -Fq \"inputs.ref == ''\" && yq -e '.jobs.\"corpus-eval-history\".needs == \"corpus-eval\" and ([.jobs.\"corpus-eval-history\".steps[] | select(.uses // \"\" | test(\"^actions/checkout@\")) | .with.ref // \"\"] | join(\"\")) == \"\"' '$ingest' >/dev/null"
check "ingest: GITHUB_TOKEN do job nos passos que leem ou gravam artefatos" \
  yq_true '[.jobs.discover, .jobs.load, .jobs."corpus-eval-history" | .steps[] | select(.run // "" | test("cli\\.mjs (ingest|snapshot)|corpus-eval-record\\.ts history")) | .env.GITHUB_TOKEN == "${{ github.token }}"] | all' "$ingest"
check "ingest: uploads.github.com só no egress de quem grava" \
  yq_true '[.jobs | to_entries[] | select(.value.steps[0].with."allowed-endpoints" // "" | test("uploads\\.github\\.com")) | .key] | sort | join(",") == "corpus-eval-history,load"' "$ingest"
no_netlify_in_ingestion() {
  ! grep -Eiq 'netlify' "$ingest" "$watch"
}
check "ingest e source-watch sem Netlify (etapa C2 da ADR 0030)" no_netlify_in_ingestion
check "ingest: accept_churn e max_pending_share no dispatch e no workflow_call, levados ao load" \
  bash -c "yq -e '.on.workflow_dispatch.inputs.accept_churn.type == \"boolean\" and .on.workflow_call.inputs.accept_churn.type == \"boolean\" and .on.workflow_dispatch.inputs.max_pending_share.type == \"string\" and .on.workflow_call.inputs.max_pending_share.type == \"string\"' '$ingest' >/dev/null && yq -r '.jobs.load.steps[] | select(.id == \"load\") | .run' '$ingest' | grep -q -- '--accept-churn' && yq -r '.jobs.load.steps[] | select(.id == \"load\") | .run' '$ingest' | grep -q -- '--max-pending-share'"
check "ingest: allowlist do load inclui Cloudflare e Neon" \
  yq_true '.jobs.load.steps[0].with."allowed-endpoints" | (test("api\\.cloudflare\\.com:443") and test("neon\\.tech:5432"))' "$ingest"
check "ingest: discover, load e corpus-eval no environment staging" \
  yq_true '[.jobs.discover, .jobs.load, .jobs."corpus-eval" | .environment == "staging"] | all' "$ingest"
check "ingest: guarda de transferência do Neon antes de qualquer job que toca o banco" \
  yq_true '.jobs."neon-transfer".environment == "staging" and .jobs.discover.needs == "neon-transfer" and (.jobs."corpus-eval".needs | contains(["neon-transfer"])) and (.jobs."corpus-eval".if | test("needs\\.neon-transfer\\.result == .success.")) and (.jobs.summary.needs | contains(["neon-transfer"]))' "$ingest"
check "ingest: a guarda só fala com a API do Neon (console), lê o input por env e não passa segredo no run" \
  bash -c "yq -e '.jobs.\"neon-transfer\".steps[0].with.\"allowed-endpoints\" | (test(\"console\\\\.neon\\\\.tech:443\") and (test(\"5432\") | not))' '$ingest' >/dev/null && yq -r '.jobs.\"neon-transfer\".steps[] | select(.id == \"guard\") | .run' '$ingest' | grep -Fq 'node scripts/neon-transfer-guard.ts' && ! yq -r '.jobs.\"neon-transfer\".steps[].run // \"\"' '$ingest' | grep -q '\${{'"
check "ingest: allow_high_transfer no dispatch e no workflow_call, boolean e desligado por padrão" \
  yq_true '.on.workflow_dispatch.inputs.allow_high_transfer.type == "boolean" and .on.workflow_dispatch.inputs.allow_high_transfer.default == false and .on.workflow_call.inputs.allow_high_transfer.type == "boolean" and .on.workflow_call.inputs.allow_high_transfer.default == false' "$ingest"
check "ingest: extract e docling-models sem environment" \
  yq_true '[.jobs.extract, .jobs."docling-models" | has("environment") | not] | all' "$ingest"
no_secrets_in_extract() {
  ! grep -Eq 'secrets\.' <<<"$(job_text "$ingest" extract)$(job_text "$ingest" docling-models)"
}
check "ingest: extract e docling-models não leem segredos" no_secrets_in_extract
check "ingest: extract em ubuntu-24.04 com timeout de 330 min" \
  yq_true '.jobs.extract."runs-on" == "ubuntu-24.04" and .jobs.extract."timeout-minutes" == 330' "$ingest"
check "ingest: cache dos modelos com a chave do uv.lock" \
  bash -c "grep -Fq \"key: docling-\\\${{ hashFiles('tools/ingest/uv.lock') }}\" '$ingest'"
check "ingest: modelos baixados com docling-tools no diretório do cache, só layout e tableformer" \
  bash -c "grep -Eq 'docling-tools models download --output-dir \\.cache/docling-models layout tableformer$' '$ingest'"
check "ingest: ModelScope fora da allowlist do docling-models" \
  bash -c "! yq -r '.jobs.\"docling-models\".steps[0].with.\"allowed-endpoints\"' '$ingest' | grep -q modelscope"
check "ingest: discover recusa fonte com ocr: true (sem modelo de OCR no cache)" \
  bash -c "yq -r '.jobs.discover.steps[].run // \"\"' '$ingest' | grep -Fq 'any(.[]; .ocr == true)'"
check "ingest: lock-pr e corpus-eval rodam com o extract pulado (!cancelled() e load success explícitos)" \
  yq_true '[.jobs."lock-pr", .jobs."corpus-eval" | .if | (test("!cancelled\\(\\)") and test("needs\\.load\\.result == .success."))] | all' "$ingest"
check "ingest: corpus-eval com o reranker do Workers AI (ADR 0027)" \
  bash -c "yq -r '.jobs.\"corpus-eval\".steps[].env.RERANKER_PROVIDER // \"\"' '$ingest' | grep -qx 'workers-ai'"
check "ingest: corpus-eval avalia o corpus real (EVAL_CORPUS=staging)" \
  bash -c "yq -r '.jobs.\"corpus-eval\".steps[].env.EVAL_CORPUS // \"\"' '$ingest' | grep -qx 'staging'"
check "ingest: corpus-eval com os limites do corpus real (retrieval-corpus), que nunca ficam abaixo da fixture no recall" \
  bash -c "yq -r '.jobs.\"corpus-eval\".steps[].run // \"\"' '$ingest' | grep -q 'corpus-eval-record.ts build' && jq -e '.\"retrieval-corpus\".\"recall@10\" >= .retrieval.\"recall@10\" and .\"retrieval-corpus\".vigencia == 1 and .\"retrieval-corpus\".recusa == 1' apps/api/evals/thresholds.json >/dev/null"
# RAGOps (ADR 0031): o corpus-eval mede os conjuntos dev, holdout e ajuste (adendo de 2026-11-14,
# os casos que saíram do holdout) e o lock só vai a PR com ele verde.
corpus_eval_dev_and_holdout() {
  local runs
  runs="$(yq -r '.jobs."corpus-eval".steps[].run // ""' "$ingest")"
  # Os conjuntos, com ou sem os argumentos que espaçam o eval quando há reescrita (ADR 0034).
  grep -Eq 'eval:retrieval( |$)' <<<"$runs" && grep -Eq 'eval:retrieval:holdout( |$)' <<<"$runs" &&
    grep -Eq 'eval:retrieval:ajuste( |$)' <<<"$runs" &&
    grep -q -- '--holdout reports/retrieval-evals-holdout.json' <<<"$runs" &&
    grep -q -- '--ajuste reports/retrieval-evals-ajuste.json' <<<"$runs" &&
    jq -e '."retrieval-ajuste".vigencia == 1 and ."retrieval-ajuste".data_referencia == 1' \
      apps/api/evals/thresholds.json >/dev/null
}
check "ingest: corpus-eval roda os conjuntos dev, holdout e ajuste e grava o registro" corpus_eval_dev_and_holdout
check "ingest: lock-pr depende do corpus-eval verde e nunca roda para o código de um PR (ref)" \
  yq_true '(.jobs."lock-pr".needs | contains(["load", "corpus-eval"])) and (.jobs."lock-pr".if | (test("needs\\.corpus-eval\\.result == .success.") and test("inputs\\.ref == ..")))' "$ingest"
check "ingest: o PR do lock leva o corpus.eval.json" \
  bash -c "grep -Fq 'path: \"corpus/corpus.eval.json\"' '$ingest'"
check "ingest: modo eval-only pula o discover (e com ele extract e load)" \
  yq_true '(.on.workflow_dispatch.inputs.mode.options | join(",")) == "full,eval-only" and .on.workflow_call.inputs.mode.default == "full" and (.jobs.discover.if | test("inputs\\.mode != .eval-only."))' "$ingest"
check "ingest: o artifact corpus-lock dura 90 dias (eval-only abre o PR do lock a partir dele)" \
  yq_true '.jobs.load.steps[] | select(.with.name == "corpus-lock") | .with."retention-days" == 90' "$ingest"
label=.github/workflows/corpus-eval-label.yml
check "corpus-eval-label: só PR do próprio repositório, dispara o ingest.yml eval-only em main" \
  bash -c "yq -e '.jobs.dispatch.if | test(\"head\\\\.repo\\\\.full_name == github\\\\.repository\")' '$label' >/dev/null && grep -Fq 'gh workflow run ingest.yml --repo \"\$REPO\" --ref main -f mode=eval-only -f ref=\"\$SHA\"' '$label'"
check "ingest: load com --migrate só no staging" \
  bash -c "grep -Eq 'ingest load --target staging .*--migrate' '$ingest'"
check "ingest: o tamanho do staging (dbBytes do relatório) sai do load e vai ao resumo, com aviso acima de 400 MB" \
  yq_true '.jobs.load.outputs.db_bytes == "${{ steps.lock.outputs.db_bytes }}" and .jobs.summary.steps[-1].env.DB_BYTES == "${{ needs.load.outputs.db_bytes }}" and ([.jobs.load.steps[].run // "" | test("400 \\* 1024 \\* 1024")] | any)' "$ingest"
# Exceção http (ADR 0028): a única porta 80 liberada no ingest.yml é a do portal antigo do SPED, no
# discover (quem baixa), e a matriz do extract só aceita http desse host.
ingest_http_exception() {
  local endpoints port80
  endpoints="$(tr ' ' '\n' <<<"$(yq -r '.jobs[].steps[0].with."allowed-endpoints" // ""' "$ingest")")"
  port80="$(sort -u <<<"$(grep -E ':80$' <<<"$endpoints" || true)")"
  [[ "$port80" == "sped.rfb.gov.br:80" ]] &&
    [[ " $(yq -r '.jobs.discover.steps[0].with."allowed-endpoints"' "$ingest") " == *" sped.rfb.gov.br:80 "* ]] &&
    grep -Fq 'startswith("http://sped.rfb.gov.br/")' "$ingest"
}
check "ingest: exceção http só para o portal antigo do SPED (porta 80 no discover e matriz)" ingest_http_exception
check "ingest: código 75 do load não é falha" \
  bash -c "yq -r '.jobs.load.steps[].run // \"\"' '$ingest' | grep -Eq '^ *75\\)'"
check "ingest: target de dispatch só aceita staging" \
  yq_true '(.on.workflow_dispatch.inputs.target.options | length) == 1 and .on.workflow_dispatch.inputs.target.options[0] == "staging"' "$ingest"
check "ingest: PR do lock com o token da App teko-release-bot" \
  yq_true '.jobs."lock-pr".steps[] | select(.uses // "" | test("^actions/create-github-app-token@")) | .with."client-id" == "${{ vars.RELEASE_APP_CLIENT_ID }}"' "$ingest"
check "ingest: commit do lock com Signed-off-by e branch chore/corpus-lock-<run_id>" \
  bash -c "grep -Fq 'Signed-off-by: ' '$ingest' && grep -Fq 'branch=\"chore/corpus-lock-\${RUN_ID}\"' '$ingest' && grep -Fq 'RUN_ID: \${{ github.run_id }}' '$ingest'"
check "ingest: o PR do lock novo fecha os anteriores da própria App" \
  bash -c "grep -Fq -- '--author \"app/\${APP_SLUG}\"' '$ingest' && grep -Fq 'startswith(\"chore/corpus-lock-\")' '$ingest' && grep -Fq 'gh pr close \"\$old\"' '$ingest'"
check "ingest: falha cedo sem NEON_STAGING_PROJECT_ID ou com BLOB_STORE desconhecido" \
  bash -c "yq -r '.jobs.discover.steps[].run // \"\"' '$ingest' | grep -q NEON_STAGING_PROJECT_ID && yq -r '.jobs.discover.steps[].run // \"\"' '$ingest' | grep -q 'BLOB_STORE .* desconhecido'"

# --- F3: source-watch.yml -------------------------------------------------------------------------
check "source-watch: harden-runner em block, como primeiro step, em todo job com steps" \
  yq_true '[.jobs[] | select(has("steps")) | .steps[0].uses | test("^step-security/harden-runner@")] | all' "$watch"
check "source-watch: egress-policy block com allowed-endpoints em todo job com steps" \
  yq_true '[.jobs[] | select(has("steps")) | .steps[0].with | (."egress-policy" == "block" and (."allowed-endpoints" // "" | length) > 0)] | all' "$watch"
check "source-watch: Neon só no egress do mark-coverage" \
  yq_true '[.jobs | to_entries[] | select(.value.steps[0].with."allowed-endpoints" // "" | test("neon\\.tech")) | .key] | join(",") == "mark-coverage"' "$watch"
check "source-watch: cron diário 0 9 * * *" \
  yq_true '.on.schedule[0].cron == "0 9 * * *"' "$watch"
check "source-watch: detect no staging e mark-coverage no corpus-watch" \
  yq_true '.jobs.detect.environment == "staging" and .jobs."mark-coverage".environment == "corpus-watch"' "$watch"
check "source-watch: mark-coverage depende do detect" \
  yq_true '.jobs."mark-coverage".needs == "detect"' "$watch"
mark_coverage_without_blob_credentials() {
  ! grep -Eq 'GITHUB_TOKEN|github\.token' <<<"$(job_text "$watch" mark-coverage)"
}
check "source-watch: mark-coverage nunca vê a credencial dos artefatos (GITHUB_TOKEN)" \
  mark_coverage_without_blob_credentials
check "source-watch: escrita nos releases só no detect e no job que chama o ingest.yml" \
  yq_true '[.jobs | to_entries[] | select(.value.permissions.contents == "write") | .key] | sort | join(",") == "detect,ingest"' "$watch"
check "source-watch: o job que chama o ingest.yml dá actions: read ao lock-pr" \
  yq_true '.jobs.ingest.permissions.actions == "read"' "$watch"
check "source-watch: GITHUB_TOKEN do job no sources-watch" \
  yq_true '.jobs.detect.steps[] | select(.run // "" | test("sources-watch")) | .env.GITHUB_TOKEN == "${{ github.token }}"' "$watch"
detect_without_database() {
  ! grep -Eq 'NEON_[A-Z_]*URL' <<<"$(job_text "$watch" detect)"
}
check "source-watch: detect não toca o banco" detect_without_database
mark_coverage_only_watch_secrets() {
  local used
  used="$(grep -Eo 'secrets[.][A-Z_]+' <<<"$(job_text "$watch" mark-coverage)" | sort -u)"
  [[ "$used" == $'secrets.NEON_PROD_WATCH_URL\nsecrets.NEON_STAGING_WATCH_URL' ]]
}
check "source-watch: mark-coverage só com os segredos do teko_watch" mark_coverage_only_watch_secrets
check "source-watch: dispara o ingest.yml no staging sem secrets: inherit" \
  yq_true '.jobs.ingest.uses == "./.github/workflows/ingest.yml" and .jobs.ingest.with.target == "staging" and (.jobs.ingest.secrets | type) == "!!map"' "$watch"

# --- F6: ops.yml (add-uptime-monitoring) ----------------------------------------------------------
ops=.github/workflows/ops.yml
check "ops: harden-runner em block com allowed-endpoints, como primeiro step, em todo job" \
  yq_true '[.jobs[] | .steps[0] | ((.uses | test("^step-security/harden-runner@")) and (.with."egress-policy" == "block") and (((.with."allowed-endpoints" // "") | length) > 0))] | all' "$ops"
check "ops: permissions {} no topo e nenhuma escrita além do actions: write da corrente do vercel-usage" \
  yq_true '((.permissions | length) == 0) and (([.jobs | to_entries[] | .key as $job | (.value.permissions // {}) | to_entries[] | select(.value == "write") | $job + "." + .key] | join(",")) == "vercel-usage.actions")' "$ops"
check "ops: cron diário, semanal e de 10 min, push só de infra/grafana e dispatch com dry_run (padrão true)" \
  yq_true '(([.on.schedule[].cron] | join(",")) == "40 9 * * *,0 6 * * 0,3-59/10 * * * *") and ((.on.push.branches | join(",")) == "main") and (.on.push.paths | contains(["infra/grafana/**"])) and (.on.workflow_dispatch.inputs.dry_run.type == "boolean") and (.on.workflow_dispatch.inputs.dry_run.default == true)' "$ops"
check "ops: grafana só em main, no environment ops, e a validação offline roda sempre" \
  yq_true '(.jobs.grafana.if | test("^github\\.ref == '"'"'refs/heads/main'"'"' && \\(")) and (.jobs.grafana.environment == "ops") and ([.jobs.grafana.steps[] | select(.run // "" | test("grafana-apply\\.ts --validate$")) | has("if") | not] | ((length == 1) and all))' "$ops"
# Cada job escolhe o cron pelo github.event.schedule: o semanal só roda o weekly-maintenance (e o
# job de métrica dele, que depende do output), o de 10 min só o vercel-usage, e nenhum job diário
# roda nos outros.
ops_jobs_pick_their_cron() {
  local daily weekly frequent
  daily="$(yq -r '[.jobs | to_entries[] | select(.value.if // "" | test("github\\.event\\.schedule == '"'"'40 9 \\* \\* \\*'"'"'")) | .key] | sort | join(",")' "$ops")"
  weekly="$(yq -r '[.jobs | to_entries[] | select(.value.if // "" | test("github\\.event\\.schedule == '"'"'0 6 \\* \\* 0'"'"'")) | .key] | sort | join(",")' "$ops")"
  frequent="$(yq -r '[.jobs | to_entries[] | select(.value.if // "" | test("github\\.event\\.schedule == '"'"'3-59/10 \\* \\* \\* \\*'"'"'")) | .key] | sort | join(",")' "$ops")"
  [[ "$daily" == "coverage-age,grafana,langfuse,prod-vuln-scan,quotas" && "$weekly" == "weekly-maintenance" && "$frequent" == "vercel-usage" ]] &&
    yq_true '(.jobs."weekly-maintenance-metrics".needs == "weekly-maintenance") and (.jobs."weekly-maintenance-metrics".if == "needs.weekly-maintenance.outputs.ok == '"'"'true'"'"'")' "$ops"
}
check "ops: os três crons escolhem jobs disjuntos (github.event.schedule)" ops_jobs_pick_their_cron
check "ops: o cron de 10 min tem grupo de concorrência próprio (não cancela o diário pendente)" \
  yq_true '(.concurrency.group | test("3-59/10")) and (.concurrency.group | test("ops-usage-")) and (.concurrency."cancel-in-progress" == false)' "$ops"
check "ops: o apply do grafana pula com aviso sem o segredo (passo de conferência antes)" \
  bash -c "yq -r '.jobs.grafana.steps[] | select(.id == \"secrets\") | .run' '$ops' | grep -q '::warning' && yq -e '[.jobs.grafana.steps[] | select(.run // \"\" | test(\"grafana-apply[.]ts --dry-run\"))] | ((length == 1) and (.[0].if == \"steps.secrets.outputs.ready == '\"'\"'true'\"'\"'\"))' '$ops' >/dev/null"
check "ops: coverage-age no corpus-watch só com as URLs do teko_watch" \
  bash -c "[[ \"\$(yq -o=json '.jobs.\"coverage-age\"' '$ops' | grep -Eo 'secrets[.][A-Z_]+' | sort -u | tr '\n' ' ')\" == 'secrets.NEON_PROD_WATCH_URL secrets.NEON_STAGING_WATCH_URL ' ]] && yq -e '.jobs.\"coverage-age\".environment == \"corpus-watch\"' '$ops' >/dev/null"
ops_quotas_without_database() {
  ! grep -Eq 'WATCH_URL|APP_URL|neon\.tech:5432' <<<"$(job_text "$ops" quotas)$(job_text "$ops" grafana)$(job_text "$ops" langfuse)$(job_text "$ops" prod-vuln-scan)$(job_text "$ops" vercel-usage)$(job_text "$ops" weekly-maintenance-metrics)"
}
check "ops: jobs do environment ops nunca veem URL de banco nem liberam a porta 5432" ops_quotas_without_database
check "ops: Neon (5432) só no coverage-age e no weekly-maintenance; grafana.net só nos jobs do ops" \
  yq_true '(([.jobs | to_entries[] | select(.value.steps[0].with."allowed-endpoints" | test("neon\\.tech:5432")) | .key] | sort | join(",")) == "coverage-age,weekly-maintenance") and (([.jobs | to_entries[] | select(.value.steps[0].with."allowed-endpoints" | test("grafana\\.net")) | .key] | sort | join(",")) == "grafana,langfuse,prod-vuln-scan,quotas,vercel-usage,weekly-maintenance-metrics")' "$ops"
check "ops: langfuse.com só no egress do job langfuse, no environment ops" \
  yq_true '(([.jobs | to_entries[] | select(.value.steps[0].with."allowed-endpoints" | test("langfuse\\.com")) | .key] | join(",")) == "langfuse") and (.jobs.langfuse.environment == "ops")' "$ops"
ops_langfuse_only_its_secrets() {
  local used
  used="$(grep -Eo 'secrets[.][A-Z_]+' <<<"$(job_text "$ops" langfuse)" | sort -u | tr '\n' ' ')"
  [[ "$used" == 'secrets.GRAFANA_OTLP_TOKEN secrets.LANGFUSE_PROD_PUBLIC_KEY secrets.LANGFUSE_PROD_SECRET_KEY secrets.LANGFUSE_STAGING_PUBLIC_KEY secrets.LANGFUSE_STAGING_SECRET_KEY ' ]]
}
check "ops: langfuse só com as chaves de admin do Langfuse e o token OTLP" ops_langfuse_only_its_secrets
check "ops: quotas no environment ops, depois do coverage-age e mesmo se ele falhar" \
  yq_true '(.jobs.quotas.environment == "ops") and (.jobs.quotas.needs == "coverage-age") and (.jobs.quotas.if | test("!cancelled\\(\\)"))' "$ops"
check "ops: dry-run só no workflow_dispatch" \
  yq_true '.env.DRY_RUN == "${{ github.event_name == '"'"'workflow_dispatch'"'"' && inputs.dry_run }}"' "$ops"

# --- F8: prod-vuln-scan (add-security-testing) ---------------------------------------------------
check "ops: prod-vuln-scan varre o SBOM da produção com o Grype, sem reprovar no scan, só com o token OTLP" \
  bash -c "[[ \"\$(yq -o=json '.jobs.\"prod-vuln-scan\"' '$ops' | grep -Eo 'secrets[.][A-Z_]+' | sort -u | tr '\n' ' ')\" == 'secrets.GRAFANA_OTLP_TOKEN ' ]] && yq -e '(.jobs.\"prod-vuln-scan\".environment == \"ops\") and ([.jobs.\"prod-vuln-scan\".steps[] | select(.uses // \"\" | test(\"^anchore/scan-action@\")) | .with.\"fail-build\" == false] | ((length == 1) and all))' '$ops' >/dev/null && yq -r '.jobs.\"prod-vuln-scan\".steps[].run // \"\"' '$ops' | grep -q 'vercel-output-production'"

# --- F7: vercel-usage e weekly-maintenance (add-usage-guard) -------------------------------------
# Segredos de um job, em ordem: "secrets.A secrets.B ".
job_secrets() {
  grep -Eo 'secrets[.][A-Z_]+' <<<"$(job_text "$ops" "$1")" | sort -u | tr '\n' ' '
}
ops_vercel_usage_contract() {
  [[ "$(job_secrets vercel-usage)" == 'secrets.GRAFANA_OTLP_TOKEN secrets.VERCEL_USAGE_TOKEN ' ]] &&
    yq_true '(.jobs."vercel-usage".environment == "ops") and (.jobs."vercel-usage".env == null) and (([.jobs | to_entries[] | select(.value.steps[0].with."allowed-endpoints" | test("vercel\\.com")) | .key] | join(",")) == "vercel-usage") and (.jobs."vercel-usage".steps[0].with."allowed-endpoints" | test("(^|\\s)api\\.vercel\\.com:443(\\s|$)"))' "$ops" &&
    grep -q '::warning' <<<"$(yq -r '.jobs."vercel-usage".steps[] | select(.id == "secrets") | .run' "$ops")" &&
    yq_true '[.jobs."vercel-usage".steps[] | select(.run // "" | test("scripts/vercel-usage\\.ts"))] | ((length == 1) and (.[0].if == "steps.secrets.outputs.ready == '"'"'true'"'"'"))' "$ops" &&
    grep -q 'pnpm --dir tools/vercel-cli install --frozen-lockfile' <<<"$(yq -r '.jobs."vercel-usage".steps[].run // ""' "$ops")" &&
    yq_true '(.jobs."vercel-usage".concurrency.group | test("schedule.*'"'"'ops-vercel-usage'"'"'.*'"'"'ops-vercel-usage-dispatch'"'"'")) and (.jobs."vercel-usage".concurrency."cancel-in-progress" == false) and (([.jobs."vercel-usage".steps[] | select(.uses // "" | test("^actions/cache/(restore|save)@")) | .with.path] | join(",")) == ".vercel-usage,.vercel-usage") and (([.jobs."vercel-usage".steps[] | select(.uses // "" | test("^actions/cache/save@")) | select(.if | test("DRY_RUN != .true."))] | length) == 1)' "$ops"
}
check "ops: vercel-usage no ops, só com VERCEL_USAGE_TOKEN e o token OTLP, api.vercel.com só nele, sem token avisa, estado no cache sem dry-run" \
  ops_vercel_usage_contract
# O agendador do Actions atrasa o cron de 10 min por horas: o run do cron mede em laço de 10 min por
# LOOP_MINUTES, e o timeout do job cobre o laço mais uma passada com redeploy (40 min).
ops_vercel_usage_loop() {
  local loop timeout run
  loop="$(yq -r '[.jobs."vercel-usage".steps[] | select(.env.LOOP_MINUTES != null) | .env.LOOP_MINUTES][0]' "$ops")"
  timeout="$(yq -r '.jobs."vercel-usage"."timeout-minutes"' "$ops")"
  run="$(yq -r '.jobs."vercel-usage".steps[] | select(.run // "" | test("scripts/vercel-usage")) | .run' "$ops")"
  [[ "$loop" =~ ^[0-9]+$ && "$timeout" =~ ^[0-9]+$ ]] && ((timeout >= loop + 40 && timeout <= 360)) &&
    grep -qF 'next=$((started + 600))' <<<"$run" &&
    grep -qF '"$LOOP" != true' <<<"$run"
}
check "ops: vercel-usage do cron mede em laço de 10 min por LOOP_MINUTES, dentro do timeout do job" \
  ops_vercel_usage_loop

# A corrente: o laço (cron ou dispatch com loop, sem dry_run nem kill_switch) dispara o próximo run
# depois de guardar o estado, só em main e nunca num run cancelado; o modo laço é o mesmo na
# concurrency do workflow, na do job, no LOOP do script e no passo do dispatch.
ops_vercel_usage_chain() {
  local mode='inputs.job == '"'"'vercel-usage'"'"' && inputs.loop && !inputs.dry_run && inputs.kill_switch == '"'"'none'"'"''
  local chain
  chain="$(yq -r '.jobs."vercel-usage".steps[] | select(.name == "Disparar o próximo run da corrente") | .run' "$ops")"
  yq_true '(.on.workflow_dispatch.inputs.loop.type == "boolean") and (.on.workflow_dispatch.inputs.loop.default == false) and (.jobs."vercel-usage".permissions.actions == "write") and (.concurrency.group | test("inputs.job == .vercel-usage. && inputs.loop")) and (.jobs."vercel-usage".steps[-1].name == "Disparar o próximo run da corrente") and (.jobs."vercel-usage".steps[-2].name == "Guardar o estado da guarda")' "$ops" &&
    grep -qF "$mode" <<<"$(yq -r '.jobs."vercel-usage".concurrency.group' "$ops")" &&
    grep -qF "$mode" <<<"$(yq -r '[.jobs."vercel-usage".steps[] | select(.env.LOOP != null) | .env.LOOP][0]' "$ops")" &&
    grep -qF "$mode" <<<"$(yq -r '.jobs."vercel-usage".steps[] | select(.name == "Disparar o próximo run da corrente") | .if' "$ops" | tr '\n' ' ' | sed 's/  */ /g')" &&
    grep -qF "!cancelled()" <<<"$(yq -r '.jobs."vercel-usage".steps[] | select(.name == "Disparar o próximo run da corrente") | .if' "$ops")" &&
    grep -qF "github.ref == 'refs/heads/main'" <<<"$(yq -r '.jobs."vercel-usage".steps[] | select(.name == "Disparar o próximo run da corrente") | .if' "$ops")" &&
    grep -qF 'gh workflow run ops.yml' <<<"$chain" &&
    grep -qF -- '--ref main -f job=vercel-usage -f loop=true -f dry_run=false' <<<"$chain"
}
check "ops: corrente do vercel-usage dispara o próximo run depois do estado, só em main, com o mesmo modo laço em todo lugar" \
  ops_vercel_usage_chain
check "ops: dispatch exercita o kill switch (0.85, 0.95, release) num projeto, padrão none/staging" \
  yq_true '(.on.workflow_dispatch.inputs.kill_switch.default == "none") and ((.on.workflow_dispatch.inputs.kill_switch.options | join(",")) == "none,0.85,0.95,release") and (.on.workflow_dispatch.inputs.kill_switch_target.default == "staging") and (.on.workflow_dispatch.inputs.maintenance_target.default == "staging") and (.on.workflow_dispatch.inputs.job.options | contains(["all", "vercel-usage", "weekly-maintenance"]))' "$ops"
ops_weekly_maintenance_contract() {
  [[ "$(job_secrets weekly-maintenance)" == 'secrets.NEON_PROD_APP_URL secrets.NEON_STAGING_APP_URL ' ]] &&
    [[ "$(job_secrets weekly-maintenance-metrics)" == 'secrets.GRAFANA_OTLP_TOKEN ' ]] &&
    yq_true '(.jobs."weekly-maintenance".environment == "maintenance") and (.jobs."weekly-maintenance-metrics".environment == "ops") and (.jobs."weekly-maintenance".outputs.ok == "${{ steps.purge.outputs.ok }}")' "$ops" &&
    grep -q 'maintenance purge' <<<"$(yq -r '.jobs."weekly-maintenance".steps[] | select(.id == "purge") | .run' "$ops")" &&
    grep -q 'ops-metrics.ts --job weekly-maintenance --success-only' <<<"$(yq -r '.jobs."weekly-maintenance-metrics".steps[].run // ""' "$ops")"
}
check "ops: weekly-maintenance no maintenance (URLs do teko_app) e o sucesso pelo ops (--success-only)" \
  ops_weekly_maintenance_contract
check "ops: nenhum run lê secrets direto (segredo só pelo env do passo)" \
  bash -c "! yq -r '.jobs[].steps[].run // \"\"' '$ops' | grep -q 'secrets[.]'"

# --- F7: deploy.yml, release.yml e neon-rehearsal.yml (add-deploy-pipelines) ----------------------
deploy=.github/workflows/deploy.yml
release=.github/workflows/release.yml
rehearsal=.github/workflows/neon-rehearsal.yml

for wf in "$deploy" "$release" "$rehearsal"; do
  name="$(basename "$wf")"
  check "${name}: permissions {} no topo" yq_true '(.permissions | length) == 0' "$wf"
  check "${name}: harden-runner em block com allowed-endpoints, como primeiro step, em todo job com steps" \
    yq_true '[.jobs[] | select(has("steps")) | .steps[0] | ((.uses | test("^step-security/harden-runner@")) and (.with."egress-policy" == "block") and (((.with."allowed-endpoints" // "") | length) > 0))] | all' "$wf"
  check "${name}: timeout-minutes em todo job com steps" \
    yq_true '[.jobs[] | select(has("steps")) | has("timeout-minutes")] | all' "$wf"
  check "${name}: checkout sem credenciais persistidas" \
    yq_true '[.jobs[] | select(has("steps")) | .steps[] | select(.uses // "" | test("^actions/checkout@")) | .with."persist-credentials" == false] | all' "$wf"
  check "${name}: actions de terceiros fixadas por SHA" \
    yq_true '[.jobs[] | select(has("steps")) | .steps[] | select(.uses // "" | test("^[^.]")) | .uses | test("@[0-9a-f]{40}$")] | all' "$wf"
done

check "deploy: push em main e em tags v*, dispatch com phase deploy ou redeploy" \
  yq_true '((.on.push.branches | join(",")) == "main") and ((.on.push.tags | join(",")) == "v*") and ((.on.workflow_dispatch.inputs.phase.options | join(",")) == "deploy,redeploy")' "$deploy"

# Sem usuários, a automação não gasta Active CPU (zero-idle-vercel-cpu): o push em main só implanta
# quando muda o runtime ou o pipeline. O filtro cobre apps, packages, infra/vercel, o lockfile e
# tudo de local que o deploy usa (workflows reutilizáveis, actions, .github/scripts e scripts/*.ts
# chamados, seguindo os .sh e os action.yml), e não cobre docs nem specs.
deploy_push_paths() {
  local paths file used item seen=" " queue=("$deploy")
  paths="$(yq -r '.on.push.paths[]' "$deploy")"
  for item in 'apps/**' 'packages/**' 'infra/vercel/**' 'tools/vercel-cli/**' 'scripts/lib/**' pnpm-lock.yaml pnpm-workspace.yaml package.json .github/workflows/deploy.yml; do
    grep -qxF -- "$item" <<<"$paths" || { echo "     falta no paths: $item"; return 1; }
  done
  while ((${#queue[@]})); do
    file="${queue[0]}"
    queue=("${queue[@]:1}")
    [[ "$seen" == *" $file "* || ! -f "$file" ]] && continue
    seen+="$file "
    used="$(grep -oE '\./\.github/(workflows|actions)/[A-Za-z0-9_.-]+|\.github/scripts/[A-Za-z0-9_.-]+\.sh|(^|[[:space:]"=])scripts/[A-Za-z0-9_-]+\.ts' "$file" | sed -E 's#^[[:space:]"=]##; s#^\./##' | sort -u)"
    while read -r item; do
      [[ -z "$item" ]] && continue
      case "$item" in
        .github/actions/*)
          queue+=("$item/action.yml")
          item="$item/**"
          ;;
        .github/workflows/* | .github/scripts/*) queue+=("$item") ;;
        # Só os da raiz: um passo com working-directory (apps/web/scripts/postbuild.ts) já está em
        # apps/**.
        scripts/*) [[ -f "$item" ]] || continue ;;
      esac
      grep -qxF -- "$item" <<<"$paths" || { echo "     $file usa $item, fora do paths"; return 1; }
    done <<<"$used"
  done
  ! grep -qE '^(docs|openspec)/' <<<"$paths"
}
check "deploy: push em main só com mudança de runtime ou do pipeline (paths cobre o que o deploy usa)" \
  deploy_push_paths
check "deploy: concurrency por ambiente, sem cancelamento" \
  yq_true '(.concurrency.group | (test("production") and test("staging"))) and (.concurrency."cancel-in-progress" == false)' "$deploy"
check "deploy: build sem nenhum segredo, no environment sem deployment e com as atestações" \
  bash -c "! yq -o=json '.jobs.build' '$deploy' | grep -q 'secrets\\.' && yq -e '.jobs.build.environment.deployment == false and .jobs.build.permissions.\"id-token\" == \"write\" and .jobs.build.permissions.attestations == \"write\"' '$deploy' >/dev/null"
check "deploy: só os jobs build e deploy usam o environment do ambiente" \
  yq_true '([.jobs | to_entries[] | select(.value | has("environment")) | .key] | sort | join(",")) == "build,deploy"' "$deploy"
check "deploy: VERCEL_TOKEN, URL de migração e chave do PostHog só no job deploy" \
  bash -c "[[ \"\$(yq -o=json '.jobs | with_entries(select(.key != \"deploy\"))' '$deploy' | grep -cE 'VERCEL_TOKEN|MIGRATE_URL|POSTHOG_CLI_API_KEY' || true)\" == 0 ]]"
check "deploy: Vercel, Neon e PostHog só no egress do job deploy" \
  yq_true '([.jobs | to_entries[] | select(.value.steps[0].with."allowed-endpoints" // "" | test("vercel|neon\\.tech|posthog")) | .key] | join(",")) == "deploy"' "$deploy"
check "deploy: build com GIT_SHA e APP_VERSION no build-vercel-output e o pack do ambiente" \
  bash -c "yq -e '.jobs.build.steps[] | select(.run // \"\" | test(\"build-vercel-output\\\\.ts\")) | ((.env.GIT_SHA == \"\${{ github.sha }}\") and (.env.APP_VERSION | test(\"needs\\\\.plan\\\\.outputs\\\\.version\")))' '$deploy' >/dev/null && grep -q 'pack-vercel-output.ts --env \"\$DEPLOY_ENV\"' <<<\"\$(yq -r '.jobs.build.steps[].run // \"\"' '$deploy')\""
check "deploy: SBOM, Grype e as atestações de proveniência e de SBOM no build" \
  yq_true '([.jobs.build.steps[].uses // "" | select(test("^(anchore/sbom-action|anchore/scan-action|actions/attest)@"))] | length) == 4 and ([.jobs.build.steps[] | select(.uses // "" | test("^actions/attest@")) | .with."sbom-path" // ""] | map(select(. != "")) | length) == 1' "$deploy"
check "deploy: inject do PostHog no build e upload no deploy" \
  yq_true '([.jobs.build.steps[] | select(.uses == "./.github/actions/posthog-sourcemaps") | .with.mode] | join(",")) == "inject" and ([.jobs.deploy.steps[] | select(.uses == "./.github/actions/posthog-sourcemaps") | .with.mode] | join(",")) == "upload"' "$deploy"
check "deploy: gh attestation verify, migrate com checagem de extensões, env sync e WAF antes do deploy" \
  bash -c "runs=\"\$(yq -r '.jobs.deploy.steps[].run // \"\"' '$deploy')\"; for p in 'gh attestation verify' 'drizzle-kit migrate' 'neon-extensions-check.sh' 'vercel-env-sync.ts --env' 'vercel-firewall.ts --env' 'vercel deploy --prebuilt --prod --skip-domain --archive=tgz' 'artifactSha256=' 'gitSha=' 'vercel promote' 'vercel rollback'; do grep -Fq -- \"\$p\" <<<\"\$runs\" || { echo \"     falta: \$p\"; exit 1; }; done"
check "deploy: ordem verify → migrate → promote-corpus → env sync → firewall → deploy → smoke → promote → smoke canônico" \
  bash -c "yq -r '.jobs.deploy.steps[].run // \"\"' '$deploy' | grep -noE 'gh attestation verify|drizzle-kit migrate|snapshot promote --lock|vercel-env-sync|vercel-firewall|vercel deploy --prebuilt|deploy-smoke.sh \"\\\$DEPLOY_ENV\" deployment|vercel promote|deploy-smoke.sh \"\\\$DEPLOY_ENV\" canonical' | cut -d: -f2 | awk '!seen[\$0]++' | tr '\n' '|' | grep -qx 'gh attestation verify|drizzle-kit migrate|snapshot promote --lock|vercel-env-sync|vercel-firewall|vercel deploy --prebuilt|deploy-smoke.sh \"\$DEPLOY_ENV\" deployment|vercel promote|deploy-smoke.sh \"\$DEPLOY_ENV\" canonical|'"
# promote-corpus (F7, antecipado da F9; ADR 0038): o snapshot do lock do commit, só na produção e só
# no deploy (o staging tem o corpus da ingestão), com a URL do owner só no env do passo e sem
# rollback automático. Um passo do job deploy, nunca um job com o environment production a mais.
check "deploy: promote-corpus só no deploy da produção, num passo do job deploy" \
  yq_true '([.jobs[] | select(has("steps")) | .steps[] | select(.run // "" | test("snapshot promote"))] | length) == 1 and (.jobs.deploy.steps[] | select(.run // "" | test("snapshot promote")) | .if == "env.PHASE == '"'"'deploy'"'"' && env.DEPLOY_ENV == '"'"'production'"'"'")' "$deploy"
check "deploy: promote-corpus usa o corpus/corpus.lock.json, sem --rollback, com ::error na recusa" \
  bash -c "run=\"\$(yq -r '.jobs.deploy.steps[] | select(.run // \"\" | test(\"snapshot promote\")) | .run' '$deploy')\"; grep -Fq 'snapshot promote --lock corpus/corpus.lock.json' <<<\"\$run\" && ! grep -Fq -- '--rollback' <<<\"\$run\" && grep -Fq '::error title=deploy::promote-corpus' <<<\"\$run\" && grep -Fq 'target-newer)' <<<\"\$run\""
check "deploy: promote-corpus com a URL do owner da produção e o store só no env do passo" \
  yq_true '.jobs.deploy.steps[] | select(.run // "" | test("snapshot promote")) | [(.env | keys | sort | join(",")) == "BLOB_STORE,DATABASE_URL,GITHUB_TOKEN", .env.DATABASE_URL == "${{ secrets.NEON_PROD_MIGRATE_URL }}", .env.BLOB_STORE == "github-releases", .env.GITHUB_TOKEN == "${{ github.token }}"] | all' "$deploy"
# O `vercel rollback` escolhe pela ordem de criação e pode cair numa deployment que nunca foi ao ar
# (exercício da F7, 2026-11-18): o rollback promove a que estava no domínio antes do promote.
rollback_promotes_previous() {
  local names before promote run
  names="$(yq -r '.jobs.deploy.steps[].name' "$deploy")"
  before="$(grep -nx 'Deployment no domínio antes do promote' <<<"$names" | cut -d: -f1)"
  promote="$(grep -nx 'vercel promote' <<<"$names" | cut -d: -f1)"
  [[ -n "$before" && -n "$promote" ]] && ((before < promote)) || return 1
  run="$(yq -r '.jobs.deploy.steps[] | select(.run // "" | test("vercel rollback")) | .run' "$deploy")"
  grep -Fq 'vercel promote "$PREVIOUS_URL"' <<<"$run" &&
    yq_true '.jobs.deploy.steps[] | select(.run // "" | test("vercel rollback")) | .env.PREVIOUS_URL == "${{ steps.previous.outputs.url }}"' "$deploy"
}
check "deploy: rollback promove a deployment que estava no domínio, lida antes do promote" \
  rollback_promotes_previous
check "deploy: falha simulada (exercício do rollback) só no staging e depois do smoke canônico" \
  bash -c "yq -r '.jobs.plan.steps[] | select(.id == \"plan\") | .run' '$deploy' | grep -Fq 'simulate_failure só vale no staging' && yq -e '.on.workflow_dispatch.inputs.simulate_failure.default == false and (.jobs.deploy.steps[] | select(.name == \"Falha simulada (exercício do rollback, só staging)\") | .if == \"env.SIMULATE_FAILURE == '\"'\"'true'\"'\"'\")' '$deploy' >/dev/null"
check "deploy: rollback só em falha depois do promote" \
  yq_true '.jobs.deploy.steps[] | select(.run // "" | test("vercel rollback")) | .if == "failure() && steps.promote.outcome == '"'"'success'"'"'"' "$deploy"
check "deploy: o firewall do deploy roda sem --lockdown (não desfaz um lockdown ativo)" \
  bash -c "! grep -q -- '--lockdown' <<<\"\$(yq -r '.jobs.deploy.steps[].run // \"\"' '$deploy')\""
check "deploy: neon-rehearsal só na produção, antes do deploy" \
  yq_true '.jobs."neon-rehearsal".uses == "./.github/workflows/neon-rehearsal.yml" and (.jobs."neon-rehearsal".if | test("production")) and (.jobs.deploy.needs | contains(["neon-rehearsal"]))' "$deploy"
# Segredo de environment num workflow reutilizável só chega se o chamador o repassar pelo nome;
# sem isso vira string vazia e o job chamado pula como se faltasse (run 44382608395, system test).
check "deploy: repassa ao neon-rehearsal só o NEON_API_KEY_PROD" \
  yq_true '((.jobs."neon-rehearsal".secrets | keys | join(",")) == "NEON_API_KEY_PROD") and (.jobs."neon-rehearsal".secrets.NEON_API_KEY_PROD == "${{ secrets.NEON_API_KEY_PROD }}")' "$deploy"
check "deploy: produção exige o staging verde para o mesmo SHA (plan)" \
  bash -c "yq -r '.jobs.plan.steps[].run // \"\"' '$deploy' | grep -q 'staging-verified.sh'"
check "deploy: audit.yml antes do build" \
  yq_true '.jobs.audit.uses == "./.github/workflows/audit.yml" and (.jobs.build.needs | contains(["audit"]))' "$deploy"
# O !cancelled() é necessário: sem ele, o neon-rehearsal pulado no staging (só roda na produção)
# pula também o system-test, mesmo com o deploy verde (run 44353931758).
check "deploy: system-test.yml depois do deploy verde, só no deploy do staging, com o SHA do run" \
  yq_true '.jobs."system-test".uses == "./.github/workflows/system-test.yml" and ((.jobs."system-test".needs | sort | join(",")) == "deploy,plan") and (.jobs."system-test".if == "${{ !cancelled() && needs.deploy.result == '"'"'success'"'"' && needs.plan.outputs.env == '"'"'staging'"'"' && needs.plan.outputs.phase == '"'"'deploy'"'"' }}") and (.jobs."system-test".with."expected-sha" == "${{ github.sha }}") and ((.jobs."system-test".secrets | keys | join(",")) == "SYSTEM_TEST_PASSKEY") and (.jobs."system-test".secrets.SYSTEM_TEST_PASSKEY == "${{ secrets.SYSTEM_TEST_PASSKEY }}")' "$deploy"
check "deploy: relatórios do smoke dentro do repositório (reports/), como o smoke.ts exige" \
  bash -c "[[ \"\$(yq -r '.jobs.deploy.steps[].run // \"\"' '$deploy' | grep -c 'reports/smoke-\\(deployment\\|canonical\\)\\.json')\" == 2 ]]"

check "release: só dispatch com a versão, só em main" \
  yq_true '((.on | keys | join(",")) == "workflow_dispatch") and (.on.workflow_dispatch.inputs.version.required == true) and (.jobs.tag.if == "github.ref == '"'"'refs/heads/main'"'"'")' "$release"
check "release: staging verde antes da tag, criada com o token da App teko-release-bot" \
  bash -c "yq -r '.jobs.tag.steps[].run // \"\"' '$release' | grep -q 'staging-verified.sh' && yq -e '[.jobs.tag.steps[] | select(.uses // \"\" | test(\"^actions/create-github-app-token@\"))] | (length == 1 and .[0].with.\"client-id\" == \"\${{ vars.RELEASE_APP_CLIENT_ID }}\")' '$release' >/dev/null && yq -e '[.jobs.tag.steps[] | select(.run // \"\" | test(\"git/refs\"))] | (length == 1 and .[0].env.GH_TOKEN == \"\${{ steps.app-token.outputs.token }}\")' '$release' >/dev/null"
check "release: valida SemVer com pré-release" \
  bash -c "grep -Fq '(-[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?\$' '$release'"

check "neon-rehearsal: workflow_call e dispatch, no environment release-rehearsal" \
  yq_true '((.on | keys | sort | join(",")) == "workflow_call,workflow_dispatch") and (.jobs.rehearsal.environment.name == "release-rehearsal")' "$rehearsal"
check "neon-rehearsal: o workflow_call declara o segredo que o deploy repassa" \
  yq_true '((.on.workflow_call.secrets | keys | join(",")) == "NEON_API_KEY_PROD") and (.on.workflow_call.secrets.NEON_API_KEY_PROD.required == false)' "$rehearsal"
check "neon-rehearsal: sem a API key, ::warning e verde" \
  bash -c "yq -r '.jobs.rehearsal.steps[] | select(.id == \"secrets\") | .run' '$rehearsal' | grep -q '::warning' && ! yq -r '.jobs.rehearsal.steps[] | select(.id == \"secrets\") | .run' '$rehearsal' | grep -A2 'NEON_API_KEY_PROD\" ||' | grep -q 'exit 1'"
check "neon-rehearsal: migrate e checagem de extensões no branch efêmero, apagado sempre" \
  bash -c "yq -r '.jobs.rehearsal.steps[].run // \"\"' '$rehearsal' | grep -q 'drizzle-kit migrate' && yq -r '.jobs.rehearsal.steps[].run // \"\"' '$rehearsal' | grep -q 'neon-extensions-check.sh' && yq -e '.jobs.rehearsal.steps[] | select(.run // \"\" | test(\"-X DELETE\")) | .if | test(\"always\\\\(\\\\)\")' '$rehearsal' >/dev/null"

# --- F7: smoke.yml e system-test.yml (add-smoke-tests) -------------------------------------------
smoke=.github/workflows/smoke.yml
system=.github/workflows/system-test.yml
for wf in "$smoke" "$system"; do
  check "$(basename "$wf"): permissions {} no topo, harden-runner em block com allowed-endpoints como primeiro step" \
    yq_true '((.permissions | length) == 0) and ([.jobs[] | .steps[0] | ((.uses | test("^step-security/harden-runner@")) and (.with."egress-policy" == "block") and (((.with."allowed-endpoints" // "") | length) > 0))] | all)' "$wf"
  check "$(basename "$wf"): nenhum job com escrita e concurrency sem cancelamento" \
    yq_true '(([.jobs[].permissions // {} | to_entries[] | select(.value == "write")] | length) == 0) and (.concurrency."cancel-in-progress" == false)' "$wf"
done
check "smoke: workflow_call e workflow_dispatch com environment (staging|production) e expected-sha" \
  yq_true '(.on | keys | sort | join(",")) == "workflow_call,workflow_dispatch" and .on.workflow_call.inputs.environment.required == true and (.on.workflow_dispatch.inputs.environment.options | join(",")) == "staging,production" and (.on.workflow_call.inputs | has("expected-sha")) and (.on.workflow_dispatch.inputs | has("expected-sha"))' "$smoke"
check "smoke: sem environment nem segredo (o canônico não usa o bypass)" \
  bash -c "yq -e '[.jobs[] | has(\"environment\")] | any | not' '$smoke' >/dev/null && ! grep -q 'secrets\\.' '$smoke'"
check "smoke: roda scripts/smoke.ts no modo canonical, com os inputs só por env" \
  bash -c "yq -r '.jobs.smoke.steps[].run // \"\"' '$smoke' | grep -q 'node scripts/smoke.ts --env \"\$ENVIRONMENT\" --mode canonical' && ! yq -r '.jobs.smoke.steps[].run // \"\"' '$smoke' | grep -q '\${{'"
check "smoke: egress só para os domínios canônicos e antigos dos dois projetos (fora o GitHub e o Node)" \
  bash -c "[[ \"\$(tr ' ' '\n' <<<\"\$(yq -r '.jobs.smoke.steps[0].with.\"allowed-endpoints\"' '$smoke')\" | grep -F 'vercel.app' | sort | tr '\n' ' ')\" == 'teko-api-staging.vercel.app:443 teko-api.vercel.app:443 tekoia-staging.vercel.app:443 tekoia.vercel.app:443 ' ]]"
check "system-test: só em main, no environment staging, com workflow_call e workflow_dispatch" \
  yq_true '(.on | keys | sort | join(",")) == "workflow_call,workflow_dispatch" and .jobs."system-test".if == "github.ref == '"'"'refs/heads/main'"'"'" and .jobs."system-test".environment == "staging" and (.on.workflow_call.inputs | has("expected-sha"))' "$system"
check "system-test: o workflow_call declara o segredo que o deploy repassa" \
  yq_true '((.on.workflow_call.secrets | keys | join(",")) == "SYSTEM_TEST_PASSKEY") and (.on.workflow_call.secrets.SYSTEM_TEST_PASSKEY.required == false)' "$system"
check "system-test: sem SYSTEM_TEST_PASSKEY avisa e pula o resto do job" \
  bash -c "yq -r '.jobs.\"system-test\".steps[] | select(.id == \"secrets\") | .run' '$system' | grep -q '::warning' && yq -e '[.jobs.\"system-test\".steps[2:][] | .if // \"\" | test(\"steps\\\\.secrets\\\\.outputs\\\\.ready == .true.\")] | (length >= 5 and all)' '$system' >/dev/null"
system_test_only_passkey() {
  local used
  used="$(grep -Eo 'secrets[.][A-Z_]+' <<<"$(job_text "$system" system-test)" | sort -u)"
  [[ "$used" == 'secrets.SYSTEM_TEST_PASSKEY' ]]
}
check "system-test: o único segredo é o SYSTEM_TEST_PASSKEY" system_test_only_passkey
check "system-test: roda o projeto Playwright separado (test:system), e o e2e não olha system/" \
  bash -c "yq -r '.jobs.\"system-test\".steps[].run // \"\"' '$system' | grep -qx 'pnpm --filter @teko/web test:system' && grep -Fq \"testDir: './e2e'\" apps/web/playwright.config.ts && grep -Fq \"testDir: './system'\" apps/web/playwright.system.config.ts && grep -Fq 'retries: 0' apps/web/playwright.system.config.ts"
check "system-test: o staging é o único host de aplicação no egress" \
  bash -c "[[ \"\$(tr ' ' '\n' <<<\"\$(yq -r '.jobs.\"system-test\".steps[0].with.\"allowed-endpoints\"' '$system')\" | grep -F 'vercel.app' | tr '\n' ' ')\" == 'tekoia-staging.vercel.app:443 ' ]]"
# O system test lê o segredo do próprio environment (job com `environment` no workflow chamado); o
# smoke não usa segredo. Quem os chama nunca repassa todos os segredos.
check "nenhum workflow usa secrets: inherit" \
  bash -c "! grep -Eq '^[[:space:]]*secrets:[[:space:]]*inherit' .github/workflows/*.yml"

# --- Semgrep: as fixtures rodam no CI (GHA-4) ---------------------------------------------------
check "security.yml roda semgrep test .semgrep/" \
  bash -c "yq -r '.jobs.semgrep.steps[].run // \"\"' .github/workflows/security.yml | grep -q 'semgrep test .semgrep/'"

echo
if ((failures > 0)); then
  echo "${failures} de ${cases} verificação(ões) falharam."
  exit 1
fi
echo "${cases} verificação(ões) ok."
