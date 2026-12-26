#!/usr/bin/env bash
# Testes do staging-verified.sh com um `gh` falso: a lista de runs vem de RUNS e a conclusão do job
# `build` de cada run vem de BUILD_<id> (vazia = o job não existe).
#
# Uso: bash .github/scripts/staging-verified.test.sh
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"
cat >"$work/bin/gh" <<'FAKE'
#!/usr/bin/env bash
if [[ "$1 $2" == "run list" ]]; then
  printf '%s\n' "$RUNS"
else
  name="BUILD_$3"
  printf '%s\n' "${!name:-}"
fi
FAKE
chmod +x "$work/bin/gh"
export PATH="${work}/bin:${PATH}" REPO=dono/repo

sha="$(printf 'a%.0s' {1..40})"
failures=0

# run <id> <status> <conclusão> <hora>
run() {
  printf '{"databaseId":%s,"status":"%s","conclusion":"%s","event":"push","createdAt":"2026-12-26T%s:00:00Z","url":"https://x/%s"}' "$1" "$2" "$3" "$4" "$1"
}

# expect <código> <descrição>: roda com RUNS e BUILD_* do ambiente.
expect() {
  local code=0
  bash "$here/staging-verified.sh" "$sha" >"$work/out" 2>&1 || code=$?
  if [[ "$code" == "$1" ]]; then
    echo "ok   $2"
  else
    echo "FAIL $2 (saída $code, esperada $1)"
    cat "$work/out"
    failures=$((failures + 1))
  fi
}

RUNS="[$(run 1 completed success 10)]" BUILD_1=success expect 0 "deploy verde com build"
RUNS="[]" expect 1 "sem nenhum run"
RUNS="[$(run 1 in_progress '' 10)]" expect 1 "run em andamento"
RUNS="[$(run 1 completed failure 10)]" BUILD_1=success expect 1 "deploy vermelho"
RUNS="[$(run 1 completed success 10)]" BUILD_1=skipped expect 1 "só um redeploy verde"
RUNS="[$(run 1 completed failure 10),$(run 2 completed success 11)]" BUILD_1=success BUILD_2=skipped \
  expect 1 "deploy vermelho seguido de redeploy verde"
RUNS="[$(run 1 completed success 10),$(run 2 completed success 11)]" BUILD_1=success BUILD_2=skipped \
  expect 0 "deploy verde seguido de redeploy verde"
RUNS="[$(run 1 completed failure 10),$(run 2 completed success 11)]" BUILD_1=skipped BUILD_2=success \
  expect 0 "novo deploy verde depois da falha"

if ((failures > 0)); then
  echo "${failures} falha(s)"
  exit 1
fi
