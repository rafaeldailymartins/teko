## MODIFIED Requirements

### Requirement: Retry só no sha logo depois do promote

No modo `canonical`, o smoke SHALL repetir só o `/healthz` e o `/api/healthz`, cada um só enquanto
responder 200 com outro `gitSha`, até 6 vezes com 5 s de intervalo; nenhuma outra checagem repete, e
no modo `deployment` nada repete.

#### Scenario: Deployment anterior por um instante

- **WHEN** as duas primeiras leituras do `/healthz` canônico trazem o sha anterior e a terceira traz o esperado
- **THEN** a checagem passa com 3 tentativas e as demais rodam uma vez cada

#### Scenario: Deployment anterior depois de a nova já ter respondido

- **WHEN** o `/healthz` canônico já trouxe o sha esperado e a primeira leitura do `/api/healthz` ainda traz o anterior
- **THEN** o `/api/healthz` repete e passa quando o sha esperado chega
