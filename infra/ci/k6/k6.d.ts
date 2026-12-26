/**
 * O pouco da API do k6 que os roteiros usam. O `@types/k6` não tem proveniência no npm, e estas
 * linhas evitam mais uma dependência (ADR 0002). Referência: https://grafana.com/docs/k6/v2.4.x/
 */
declare module 'k6' {
  export function check<T>(value: T, sets: Record<string, (value: T) => boolean>): boolean
  export function sleep(seconds: number): void
  export function fail(message: string): never
}

declare module 'k6/http' {
  interface Response {
    readonly status: number
    readonly body: string | null
    readonly headers: Readonly<Record<string, string>>
  }
  interface Params {
    readonly headers?: Readonly<Record<string, string>>
    readonly tags?: Readonly<Record<string, string>>
    readonly timeout?: string
  }
  const http: {
    get(url: string, params?: Params): Response
    post(url: string, body: string, params?: Params): Response
  }
  export default http
}

declare module 'k6/data' {
  export class SharedArray<T> {
    constructor(name: string, load: () => T[])
    readonly length: number
    readonly [index: number]: T
  }
}

declare module 'k6/execution' {
  const execution: {
    readonly vu: { readonly idInTest: number; readonly iterationInScenario: number }
  }
  export default execution
}

/** Lê um arquivo relativo ao roteiro (só no contexto de init). */
declare function open(path: string): string

/** Variáveis passadas com `k6 run -e NOME=valor`. */
declare const __ENV: Readonly<Record<string, string | undefined>>
