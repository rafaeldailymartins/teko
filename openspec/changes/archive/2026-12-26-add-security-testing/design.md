# Design

## Context

O deploy já gera o SBOM (syft), reprova high ou critical com correção (Grype) e atesta o tarball.
Context7: `/websites/zaproxy` (baseline), `/anchore/grype`.

## Decisions

- **Gate do ZAP pelo relatório, não pela saída.** O script classifica por regra (WARN ou FAIL), não por
  risco. O `zap-gate.ts` lê o JSON e reprova risco médio ou alto. Relatório sem site é erro.
- **Exceção com motivo**, por regra e, se der, por caminho. A que não serve mais aparece no resumo.
- **ZAP ativo fica de fora:** o roteiro pede o baseline, e um ataque ao staging gastaria CPU da Vercel.
- **O `prod-vuln-scan` lê o SBOM do artifact do deploy**, sem baixar nada da Vercel. Artifact expirado
  (90 dias sem release) deixa o job vermelho.
- **Conta também o achado sem correção.** O gate do deploy só olha os corrigíveis; o alerta precisa
  saber de todos. As exceções do `osv-scanner.toml` valem aqui, com o mesmo prazo.
- **Sem release automático.** O job avisa por e-mail e o mantenedor roda o `release.yml`: o fluxo de
  hotfix automático depende do `release-gate` da F9.

## Risks / Trade-offs

- O baseline não acha falha de lógica. Ele cobre headers, cookies, CSP e vazamento em páginas.
