#!/usr/bin/env bash
# ZAP baseline (passivo) e o gate por risco (scripts/zap-gate.ts).
#
#   bash infra/ci/zap/baseline.sh stack     # stack de CI no ar (infra/ci/up.sh), porta TEKO_CI_PORT
#   bash infra/ci/zap/baseline.sh staging   # https://tekoia-staging.vercel.app, rastreador curto
#
# Relatórios em reports/zap/ (fora do git). O código de saída do zap-baseline.py só importa quando ele
# não rodou (3): 1 e 2 dizem que há alertas, e quem decide é o gate.
set -euo pipefail

cd "$(dirname "$0")/../../.."
image="${ZAP_IMAGE:-zaproxy/zap-stable:2.17.1@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c}"
target="${1:-}"
case "$target" in
  stack)
    # Pela rede do host, com o endereço que o usuário usaria: a API e a CSP conferem a origem.
    url="http://localhost:${TEKO_CI_PORT:-8080}/pt-BR/"
    network=(--network host)
    options=(-m 3)
    ;;
  staging)
    url=https://tekoia-staging.vercel.app/pt-BR/
    network=()
    # Rastreador raso, com pausa e sem a API: poucas dezenas de requests a páginas estáticas.
    options=(-m 1 -z "-config spider.maxDepth=2 -config spider.maxChildren=15 -config spider.threadCount=1 -config globalexcludeurl.url_list.url(0).regex=^https://[^/]+/(api/.*|healthz)\$ -config globalexcludeurl.url_list.url(0).enabled=true")
    ;;
  *)
    echo "uso: baseline.sh stack|staging" >&2
    exit 64
    ;;
esac

out="reports/zap"
rm -rf "$out"
mkdir -p "$out"
# O usuário do ZAP (uid 1000) grava o relatório num diretório do runner.
chmod 777 "$out"
workdir="$PWD/$out"
if command -v cygpath >/dev/null; then
  workdir="$(cygpath -w "$workdir")"
  export MSYS_NO_PATHCONV=1
fi

status=0
docker run --rm "${network[@]}" -v "$workdir:/zap/wrk:rw" "$image" \
  zap-baseline.py -t "$url" -J "$target.json" -r "$target.html" "${options[@]}" \
  >"$out/$target.log" 2>&1 || status=$?
if [[ "$status" -ge 3 || ! -s "$out/$target.json" ]]; then
  echo "::error title=zap::o ZAP não terminou (saída $status)"
  cat "$out/$target.log"
  exit 1
fi
node scripts/zap-gate.ts "$out/$target.json" --title "ZAP baseline ($target)"
