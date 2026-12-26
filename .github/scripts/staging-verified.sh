#!/usr/bin/env bash
# staging-verified (F7): o commit só vai para produção se o último run concluído do deploy.yml em
# `main` para aquele SHA terminou verde (build atestado, migrate, deploy, smoke e, quando ligado, o
# system test do staging). Um `phase: redeploy` (rotação de Sensitive) termina verde no mesmo SHA sem
# construí-lo, só republica a deployment anterior: por isso o run só vale com o job `build` verde.
# Usado pelo release.yml antes de criar a tag e pelo deploy.yml de produção
# antes de construir. Na F9 vira parte do job `release-gate`.
#
# Uso: GH_TOKEN=<token com actions: read> REPO=<dono/repo> bash .github/scripts/staging-verified.sh <sha>
# Saída: 0 verde; 1 sem run, run em andamento ou vermelho; 2 uso errado.
set -euo pipefail

sha="${1:-}"
repo="${REPO:?defina REPO (dono/repo)}"
if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "uso: REPO=<dono/repo> bash .github/scripts/staging-verified.sh <sha de 40 hex>" >&2
  exit 2
fi

runs="$(gh run list --repo "$repo" --workflow deploy.yml --branch main --commit "$sha" \
  --limit 20 --json databaseId,status,conclusion,event,createdAt,url)"
completed="$(jq -c '[.[] | select(.status == "completed")] | sort_by(.createdAt) | reverse | .[]' <<<"$runs")"
latest=""
while IFS= read -r run; do
  [[ -n "$run" ]] || continue
  if [[ "$(jq -r '.conclusion' <<<"$run")" == success ]]; then
    id="$(jq -r '.databaseId' <<<"$run")"
    build="$(gh run view "$id" --repo "$repo" --json jobs --jq '.jobs[] | select(.name == "build") | .conclusion' </dev/null)"
    if [[ "$build" != success ]]; then
      echo "run ${id} é um redeploy (sem build do commit): não conta como staging verificado."
      continue
    fi
  fi
  latest="$run"
  break
done <<<"$completed"
pending="$(jq '[.[] | select(.status != "completed")] | length' <<<"$runs")"

if [[ -z "$latest" ]]; then
  if ((pending > 0)); then
    echo "::error title=staging-verified::o deploy de staging de ${sha} ainda está rodando; espere terminar."
  else
    echo "::error title=staging-verified::nenhum deploy de staging com build em main para ${sha}; o commit nunca foi para o staging (rode Deploy em main com phase deploy)."
  fi
  exit 1
fi

conclusion="$(jq -r '.conclusion' <<<"$latest")"
url="$(jq -r '.url' <<<"$latest")"
if [[ "$conclusion" != success ]]; then
  echo "::error title=staging-verified::o último deploy de staging de ${sha} terminou ${conclusion}: ${url}"
  exit 1
fi
echo "staging verde para ${sha}: ${url}"
