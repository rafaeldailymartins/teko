# Design

## Decisões

1. **Um stream por usuário também no claim.** O aceite já recusava a segunda pergunta com a primeira
   em stream, mas duas perguntas aceitas antes do primeiro stream passavam. O claim confere o mesmo
   critério sob o advisory lock do usuário, e a pergunta recusada continua `pending`. Alternativa: um
   índice único parcial; descartada porque um stream morto (sem `finish`) o seguraria para sempre, e o
   critério atual expira em 110 s.
2. **Número de ato por contexto.** Só a forma `N/AAAA` é ambígua, então só ela confere o que vem antes
   (nome do ato, órgão, "nº"). "03/2024" sozinho continua sendo mês. Alternativa: recusar meses de um
   dígito; descartada porque "5/2010" é escrita comum de período.
3. **A recusa limpa o texto no web.** O servidor só sabe que nenhuma citação é válida no fim; segurar
   o stream até lá acabaria com a resposta em tempo real. A tela passa a mostrar o mesmo que a
   conversa reaberta.
4. **Cache do histórico descartado no envio**, e não só no fim: quem troca de conversa no meio do
   stream desmonta o chat antes do `onFinish`.
5. **Redeploy reconhecido pelo job `build`.** O input do dispatch não aparece na API de runs; o job
   `build`, que o redeploy pula, aparece.

6. **Cenários renomeados direto na spec.** O delta do OpenSpec não renomeia nem apaga cenário. Três
   títulos presos a fases ou à Netlify mudaram direto em `openspec/specs/` ("Fonte ausente", "Banco sem
   corpus" e "Backend da Netlify recusado"), e saiu o cenário "Landing de produção antes da F7", que
   perdeu o objeto: a landing está no ar, e "Check desligado fora da conta" cobre o caso geral.

## Fontes Context7

Nenhuma: só código do repositório e APIs já em uso, sem biblioteca nova.
