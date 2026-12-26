# Design

## Context

A produção roda no Hobby, onde cada pergunta gasta CPU e cota: carga lá é proibida. A stack de CI tem
os limites de uma instância Fluid (1 vCPU, 2 GB). Context7: `/grafana/k6-docs`.

## Decisions

- **k6 pela imagem oficial fixada por digest**, com os roteiros em TypeScript. Tipos mínimos próprios
  (`k6.d.ts`), porque o `@types/k6` não tem proveniência (ADR 0002).
- **Trava de endereço no roteiro:** `BASE_URL` fora da stack aborta o teste.
- **Um usuário por VU e texto único por pergunta.** A API aceita um stream por usuário, e o cache de
  respostas esconderia a busca.
- **Os limites valem para a stack de CI, não para a Vercel.** Pegam regressão; não prometem latência em
  produção.

## Risks / Trade-offs

- O runner compartilhado varia. Os limites têm folga sobre o medido.
