#!/usr/bin/env bash
# Sobe a stack descartável de CI (infra/ci/compose.yaml) com a fixture única e uma sessão de teste:
#
#   1. imagem candidata da API (apps/api/Dockerfile), export estático do web (com os chunk ids do
#      PostHog, scripts/sourcemaps.ts) e os snippets do Caddy (scripts/caddy-static-site.ts, em
#      infra/ci/.static-site.caddy);
#   2. Postgres, com os roles do Neon;
#   3. migrações e fixture pelo mesmo caminho da ingestão (cli seed-fixtures, owner);
#   4. API (APP_ENV=ci, LLM e embeddings fake) e Caddy em http://localhost:8080;
#   5. usuário e sessão de teste (cli seed-dev-session): o cookie vai para E2E_SESSION_COOKIE no
#      $GITHUB_ENV (Actions) ou para infra/ci/.e2e.env (local, fora do git).
#
# Uso: bash infra/ci/up.sh [completo|carga|llm] (na raiz; Docker e pnpm):
#   - completo (padrão): tudo acima (e2e e ZAP);
#   - carga: só Postgres e API, com os tetos de cota abertos (compose.load.yaml) e os cookies de
#     TEKO_CI_LOAD_USERS usuários (padrão 40) em infra/ci/.load-sessions.json, para o k6;
#   - llm: só Postgres e API, com a cadeia de LLM real (compose.llm.yaml; GEMINI_API_KEY e
#     GROQ_API_KEY do ambiente) e a API em http://127.0.0.1:4010, para as evals de geração e o red
#     team.
# TEKO_CI_PORT troca a porta do Caddy (padrão 8080). Derruba com:
#   BETTER_AUTH_SECRET=teardown docker compose -f infra/ci/compose.yaml down --volumes
set -euo pipefail

cd "$(dirname "$0")/../.."
profile="${1:-completo}"
compose=(docker compose -f infra/ci/compose.yaml)
case "$profile" in
  completo) ;;
  carga) compose+=(-f infra/ci/compose.load.yaml) ;;
  llm)
    : "${GEMINI_API_KEY:?o perfil llm exige GEMINI_API_KEY}" "${GROQ_API_KEY:?o perfil llm exige GROQ_API_KEY}"
    compose+=(-f infra/ci/compose.llm.yaml)
    ;;
  *)
    echo "perfil desconhecido: $profile (use completo, carga ou llm)" >&2
    exit 64
    ;;
esac
export TEKO_CI_PORT="${TEKO_CI_PORT:-8080}"
origin="http://localhost:$TEKO_CI_PORT"

# Segredo do Better Auth da stack: aleatório a cada subida, nunca reaproveitado.
BETTER_AUTH_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
export BETTER_AUTH_SECRET

echo "::group::imagem da API"
docker build -f apps/api/Dockerfile \
  --build-arg APP_VERSION=0.0.0 --build-arg "GIT_SHA=$(git rev-parse HEAD)" \
  -t teko-api:ci .
echo "::endgroup::"

if [[ "$profile" == completo ]]; then
  echo "::group::export do web"
  # Chave pública fictícia (não é segredo nem projeto real): com ela, aceitar a medição carrega o
  # posthog-js como na produção, e o e2e de consentimento intercepta os hosts da UE (nada sai para a
  # rede). As outras jornadas começam com a medição recusada e não carregam o SDK. A mesma chave liga
  # a captura de erros do navegador e o report-to da CSP (ADR 0037), e o release segue o do staging.
  export NEXT_PUBLIC_POSTHOG_KEY=phc_teko_ci_e2e_ficticia
  export NEXT_PUBLIC_POSTHOG_ERRORS_KEY=phc_teko_ci_e2e_ficticia
  NEXT_PUBLIC_TEKO_RELEASE="teko@$(git rev-parse --short=7 HEAD)"
  export NEXT_PUBLIC_TEKO_RELEASE
  pnpm --filter @teko/web build
  # Chunk ids do PostHog nos chunks do export, offline (scripts/sourcemaps.ts): o e2e roda sobre o
  # bundle injetado, como o do deploy. Precisa do posthog-cli em tools/posthog-cli/bin
  # (`pnpm --dir tools/posthog-cli install --frozen-lockfile && node tools/posthog-cli/install-binary.mjs`).
  node scripts/sourcemaps.ts inject --only web
  # O pós-build de novo, com o mesmo env: o orçamento de bundle passa a medir os chunks injetados.
  (cd apps/web && node scripts/postbuild.ts)
  # Snippets do Caddy (headers, CSP por documento, 404 por locale) a partir do export recém-gerado.
  node scripts/caddy-static-site.ts
  echo "::endgroup::"
fi

echo "::group::Postgres, migrações e fixture"
"${compose[@]}" up -d --wait postgres
owner_url='postgresql://teko_owner:owner-ci-only@127.0.0.1:55432/teko'
app_url='postgresql://teko_app:app-ci-only@127.0.0.1:55432/teko'
(
  cd apps/api
  APP_ENV=ci WEB_ORIGIN="$origin" DATABASE_URL="$owner_url" \
    EMBEDDINGS_PROVIDER=fake EMBEDDINGS_FIXTURE_PATH=test/fixtures/corpus/embeddings.json.gz \
    node src/cli.ts seed-fixtures --migrate
)
echo "::endgroup::"

echo "::group::API"
"${compose[@]}" up -d --wait api
echo "::endgroup::"

if [[ "$profile" == llm ]]; then
  echo "stack de CI (llm) no ar: API em http://127.0.0.1:4010"
  exit 0
fi

# Sessões de teste: uma linha de JSON por usuário.
seed_sessions() {
  (
    cd apps/api
    APP_ENV=ci WEB_ORIGIN="$origin" DATABASE_URL="$app_url" \
      EMBEDDINGS_PROVIDER=fake EMBEDDINGS_FIXTURE_PATH=test/fixtures/corpus/embeddings.json.gz \
      node src/cli.ts seed-dev-session "$@"
  )
}

if [[ "$profile" == carga ]]; then
  seed_sessions --email carga@teko.localhost --name 'Carga' \
    --count "${TEKO_CI_LOAD_USERS:-40}" >infra/ci/.load-sessions.jsonl
  node -e '
    const { readFileSync, writeFileSync } = require("node:fs")
    const lines = readFileSync("infra/ci/.load-sessions.jsonl", "utf8").trim().split("\n")
    writeFileSync("infra/ci/.load-sessions.json", JSON.stringify(lines.map((line) => JSON.parse(line).cookie)))
  '
  rm infra/ci/.load-sessions.jsonl
  echo "stack de CI (carga) no ar; sessões em infra/ci/.load-sessions.json"
  exit 0
fi

echo "::group::Caddy"
"${compose[@]}" up -d --wait caddy
echo "::endgroup::"

session="$(seed_sessions --email e2e@teko.localhost --name 'E2E')"
cookie="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).cookie)' "$session")"

if [[ -n "${GITHUB_ENV:-}" ]]; then
  echo "::add-mask::${cookie#*=}"
  echo "E2E_SESSION_COOKIE=$cookie" >>"$GITHUB_ENV"
else
  printf 'E2E_SESSION_COOKIE=%s\n' "$cookie" >infra/ci/.e2e.env
  echo "cookie de sessão em infra/ci/.e2e.env"
fi
echo "stack de CI no ar em $origin"
