#!/usr/bin/env bash
# Smoke do deploy.yml: confere os argumentos e chama o scripts/smoke.ts com o contrato
#
#   node scripts/smoke.ts --env staging|production --mode deployment|canonical \
#     --base-url <url> --expected-sha <40 hex> [--out <arquivo.json>]
#
# (no modo deployment ele lê VERCEL_AUTOMATION_BYPASS_SECRET do ambiente).
#
# Uso: bash .github/scripts/deploy-smoke.sh <env> <mode> <base-url> <expected-sha> [<out.json>]
# Saída: 0 smoke verde; 1 falha; 2 uso errado.
set -euo pipefail

usage() {
  echo "uso: bash .github/scripts/deploy-smoke.sh staging|production deployment|canonical <https://*.vercel.app> <sha de 40 hex> [<out.json>]" >&2
  exit 2
}

(($# == 4 || $# == 5)) || usage
env_name="$1"
mode="$2"
base_url="$3"
expected_sha="$4"
out="${5:-}"

[[ "$env_name" == staging || "$env_name" == production ]] || usage
[[ "$mode" == deployment || "$mode" == canonical ]] || usage
[[ "$base_url" =~ ^https://[a-z0-9.-]+\.vercel\.app$ ]] || usage
[[ "$expected_sha" =~ ^[0-9a-f]{40}$ ]] || usage

args=(--env "$env_name" --mode "$mode" --base-url "$base_url" --expected-sha "$expected_sha")
if [[ -n "$out" ]]; then
  args+=(--out "$out")
fi
exec node scripts/smoke.ts "${args[@]}"
