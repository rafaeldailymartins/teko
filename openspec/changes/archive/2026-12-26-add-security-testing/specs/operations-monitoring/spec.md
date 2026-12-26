# operations-monitoring

## ADDED Requirements

### Requirement: Vulnerabilidades do que está em produção

O job `prod-vuln-scan` MUST varrer todo dia, com o Grype, o SBOM do último deploy verde de uma tag `v*`
e empurrar `teko_prod_vuln_findings{severity}` para todas as severidades, inclusive as zeradas, sem
acessar a Vercel nem o Neon. High ou critical SHALL deixar o job vermelho depois do envio. Exceções do
`osv-scanner.toml` MUST valer só até o prazo delas.

#### Scenario: Advisory novo depois do deploy

- **WHEN** sai um advisory high para um pacote que está no SBOM da produção
- **THEN** o job seguinte envia `teko_prod_vuln_findings{severity="high"}` igual a 1, fica vermelho e o
  alerta `teko-prod-vuln-scan` dispara

#### Scenario: Achado corrigido

- **WHEN** a versão corrigida chega à produção
- **THEN** a métrica volta a 0

#### Scenario: Exceção vencida

- **WHEN** a exceção de um advisory venceu ontem
- **THEN** o achado volta a contar
