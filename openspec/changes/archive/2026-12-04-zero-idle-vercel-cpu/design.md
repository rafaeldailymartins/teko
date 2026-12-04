# Design

## Contexto

A Function `index` (Fastify, ADR 0017) é o único gasto de Fluid Active CPU do Tekó; o web é
estático na CDN. Sem usuários, só a automação a invoca: o Synthetic Monitoring e o deploy (smoke da
URL única, smoke canônico e, no staging, o system test).

## Decisões

1. **Nenhum check sintético na Function.** A landing estática já cobre o que o monitoramento contínuo
   precisa ver sem usuários: a borda no ar e a pausa da conta (503 `DEPLOYMENT_PAUSED` ou 402
   `DEPLOYMENT_DISABLED`, que a Vercel devolve também no estático). Uma Function quebrada com a
   borda no ar só aparece no smoke do próximo deploy ou nos alertas de 5xx da API com tráfego real
   (`teko-api-5xx`); é a troca aceita pela regra de custo zero sem usuários.
   Os dois `/healthz` continuam no JSON, desligados, para documentar o alvo e o corpo esperado.
2. **Validação por caminho, não por frequência.** `FUNCTION_PATH` (o mesmo `API_PATH_PATTERN` do
   `build-vercel-output.ts`) reprova qualquer check ligado em `/healthz` ou `/api`. O mínimo de 60 min
   da `reduce-api-cold-start` sai.
3. **Janelas dos alertas sintéticos:** continuam em 65 min. Com a landing a cada 15 min, a regra "a
   janela passa da frequência do check ligado mais lento" segue valendo, e os cenários de pausa por
   20 e 65 min não mudam.
4. **Filtro de caminhos no push em `main`.** O GitHub não avalia `paths` em push de tag, então a
   produção por tag `v*` não muda; o dispatch também não passa pelo filtro. A lista é explícita
   (runtime, lockfile e catálogo, scripts do build e do smoke, workflows reutilizáveis, actions e
   `.github/scripts` do deploy). Para não deixar de fora algo que o deploy usa, o
   `ci-config.test.sh` segue a cadeia a partir do `deploy.yml` (workflows `uses: ./`, `action.yml`
   das actions locais, `.sh` chamados e `scripts/*.ts` da raiz) e reprova o que faltar. O check já
   pegou o `scripts/sourcemaps.ts`, usado pela action `posthog-sourcemaps`.
5. **Fora do escopo:** o `corpus/corpus.lock.json` só pesa no `promote-corpus` da produção, que sai
   por tag; um PR de lock não precisa mais implantar o staging.

## Riscos

- Uma dependência nova do deploy fora do filtro deixaria o staging atrás do `main`. Mitigação: o
  check da cadeia, e o dispatch do `deploy.yml` para implantar à mão.
- Sem o `/healthz` sintético, a Function só é exercitada no deploy. Mitigação: o smoke de cada
  deploy e o `teko-api-5xx` quando houver tráfego.

## Fontes Context7

- `/websites/github_en_actions` (2026-12-04): `paths` não é avaliado em push de tag; com `branches`
  e `paths`, o workflow roda só quando os dois batem.
