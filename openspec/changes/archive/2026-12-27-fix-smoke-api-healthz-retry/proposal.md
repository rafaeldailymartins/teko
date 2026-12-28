# Proposal

## Why

O deploy de staging do PR #205 (run 52200580122, 2026-12-27) falhou no smoke canônico e desfez um
promote bom. O `/healthz` já respondia com o sha novo na 2ª tentativa; 0,2 s depois, o `/api/healthz`
ainda caiu na deployment anterior, e ele não repetia. O smoke supunha que, visto o sha novo uma vez,
o domínio inteiro já o servia. A produção usa o mesmo smoke e corre o mesmo risco.

## What Changes

- No modo `canonical`, o `/api/healthz` também repete enquanto responder 200 com outro `gitSha`, com
  o mesmo limite do `/healthz` (6 tentativas, 5 s de intervalo).
- As demais checagens continuam sem repetição, e no modo `deployment` nada repete.

## Capabilities

### Modified Capabilities

- `deploy-verification`: "Retry só no sha logo depois do promote" passa a valer para as duas
  checagens que conferem o `gitSha`.

## Impact

- `scripts/smoke.ts` e `scripts/smoke.test.ts`; `docs/architecture/ci-cd-e-ambientes.md`.
- Um deploy com o sha errado de verdade leva até 25 s a mais para reprovar e voltar.
