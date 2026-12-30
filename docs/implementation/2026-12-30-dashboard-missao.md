# Dashboard Missão

STATUS: CONCLUÍDO

**Telas aprovadas:** `docs/implementation/anexos/2026-12-30-dashboard-missao-telas/index.html`, em 30/12/2026
("Aprovar o protótipo"). A aprovação cobre a implementação, conforme proposto junto da tela.

## Decisões
- "Probabilidade de chegar a Marte" = investimentos contados na meta ÷ meta do mês (máximo 100%).
- Frentes fixas: pessoal, casa, pj, reembolsavel. Campo opcional em lançamentos, compromissos e recorrências.
- Totais do mês continuam somando os gastos reembolsáveis (regra atual não muda sem combinar).
- O dashboard anterior continua em "Visão geral", para não perder contas vencidas, caixa, limite e objetivos.

## Itens
| Item | O que é | Aceite | Status |
|---|---|---|---|
| I-01 | Migração 15: frente e data do reembolso | aplica no PostgreSQL e recusa frente inválida | [x] |
| I-02 | Cálculos da Missão no motor | testes do motor | [x] |
| I-03 | Campo Frente nos cadastros | tipos e build | [x] |
| I-04 | Tela Missão e Visão geral | navegador com dados simulados, desktop e celular | [x] |

## Prontidão
🟢 build, testes, PostgreSQL local e navegador. 🔴 nada. A migração no Supabase real é aplicada pelo responsável.

## Verificação
- `npx vitest run` (52 testes), `npx tsc --noEmit` e `npm run build` sem erros.
- Migração 15 aplicada no PostgreSQL local; frente inválida recusada.
- Navegador com dados simulados (computador e celular): filtro por frente, ocultar valores, empréstimo entre
  envelopes, Visão geral e campo Frente no lançamento.
- Não testado: com os dados reais da família e no Supabase real.
