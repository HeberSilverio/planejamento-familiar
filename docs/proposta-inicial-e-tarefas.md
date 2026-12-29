# Lar.Contas — proposta inicial e tarefas

Documento consolidado em 29/12/2026 a partir da especificação inicial enviada por Héber, do plano de telas existente e das decisões financeiras registradas no projeto.

Este documento distingue o escopo original do andamento registrado. Uma tarefa marcada como concluída no plano de telas não significa que todos os critérios de aceitação do produto foram validados com dados reais.

## 1. Onde as tarefas estão documentadas

- [Plano de criação das telas](../todo/plano_telas.md): checklist de telas, com tarefas concluídas e pendentes.
- [Decisões técnicas](../AGENTS.md): regras de arquitetura e cálculo que devem ser preservadas durante o desenvolvimento.
- [Estrutura SQL](../supabase/schema.sql): arquivo destinado à recriação manual da estrutura do banco.
- Este documento: visão consolidada da proposta inicial, ordem original de execução, andamento registrado e evolução das regras.

O README atual é uma apresentação genérica do projeto, não o plano inicial de implementação.

### Documentos de origem enviados na conversa

Os documentos abaixo são anexos da conversa e não estão copiados na íntegra nesta pasta:

1. **Tarefa para o Lovable — Aplicativo de Planejamento Financeiro Familiar + Gamificação**: especificação inicial, com 44 seções.
2. **Tarefa para o Lovable — Corrigir o motor financeiro do Lar.Contas**: revisão das regras de receitas, pagamentos por ocorrência e vencimentos.
3. **AUDITORIA DO PROJETO — PLANEJAMENTO FINANCEIRO FAMILIAR**: roteiro de investigação e evolução do motor, telas, envelopes e fluxo de caixa.

Este arquivo é uma consolidação, não uma reprodução integral desses anexos nem uma nova auditoria do aplicativo.

## 2. Proposta inicial do produto

Criar um aplicativo web responsivo para gerenciamento financeiro familiar, planejamento de médio e longo prazo, simulação de decisões e, posteriormente, gamificação da evolução financeira da família.

O diferencial proposto é um **motor de planejamento financeiro**, e não apenas uma lista de receitas e despesas. A família deve conseguir responder:

- Quanto está disponível no mês e se ele fecha positivo ou negativo?
- Quais despesas, dívidas e parcelas já estão comprometidas?
- Quando as parcelas terminam?
- Quanto pode ser gasto sem comprometer o planejamento?
- Qual o impacto de uma nova compra, renda ou dívida?
- Quanto falta para cumprir a meta de investimentos e os objetivos?
- Como a situação evolui em 6 meses, 1 ano, 2 anos e 5 anos?

### Escopo funcional original

- Família, membros e fontes de renda, com participação opcional no orçamento familiar.
- Contas, cartões, categorias, lançamentos, recorrências e parcelamentos.
- Dashboard, balanço mensal, planejamento e compromissos futuros.
- Dívidas e estratégias de quitação.
- Compras planejadas e análise de viabilidade.
- Objetivos e investimentos.
- Simulador de cenários separado dos dados reais.
- Relatórios, alertas, limite seguro de gastos e gamificação.

### Princípios da proposta

- Utilizar dados reais; não depender de dados fictícios para demonstrar funcionamento.
- Separar apresentação, acesso aos dados, tipos e regras financeiras.
- Centralizar os cálculos para manter as telas consistentes.
- Recalcular projeções após alterações dos dados financeiros.
- Manter simulações separadas do planejamento real.
- Proteger os dados para que cada família veja apenas o que lhe pertence.
- Documentar tabelas, índices, relacionamentos, triggers e políticas de acesso em SQL.
- Organizar a arquitetura visando uma futura migração para infraestrutura própria na Hetzner; essa migração é uma intenção original, não uma entrega confirmada.

## 3. Stack solicitada e stack do projeto

A especificação inicial pediu React, TypeScript, Vite, Tailwind CSS, persistência, Recharts, React Router, formulários com validação e componentes reutilizáveis.

O projeto utiliza **React, TypeScript, Vite, Tailwind CSS, Recharts e Lovable Cloud**, com **TanStack Start e TanStack Router** para estrutura e navegação. Portanto, a solicitação original de React Router não corresponde ao roteador adotado no projeto.

## 4. Ordem original de implementação

As seis fases abaixo reproduzem a ordem da seção 42 da especificação inicial. Elas são diferentes das três fases do checklist de telas criado posteriormente.

### Fase 1 — Fundação e cadastros

Estrutura React, layout, navegação, persistência, família, receitas, categorias, despesas e compromissos.

### Fase 2 — Planejamento financeiro

Planejamento mensal, projeções de 6 meses, 1 ano, 2 anos e 5 anos, Dashboard, balanço mensal e visão de faturas/parcelas futuras.

### Fase 3 — Decisões e metas

Cartões, dívidas, investimentos, objetivos e compras planejadas.

### Fase 4 — Simulador

Simulador “E se?”, cenários, comparação entre cenários e impactos em 6 meses, 1, 2 e 5 anos.

### Fase 5 — Gamificação

Gamificação, XP, níveis, missões, recompensas e conquistas.

### Fase 6 — Relatórios e refinamento

Relatórios, refinamento visual, uso em desktop e celular, validações e otimização.

## 5. Andamento registrado no plano de telas

Fonte: [todo/plano_telas.md](../todo/plano_telas.md), consultado em 29/12/2026. Os estados abaixo reproduzem o checklist existente; não resultam de testes novos nesta documentação.

| Grupo do plano de telas | Tela | Estado registrado |
| --- | --- | --- |
| Fase 1 — Dados reais | Dashboard | Concluída |
| Fase 1 — Dados reais | Família | Concluída |
| Fase 1 — Dados reais | Financeiro | Concluída |
| Fase 2 — Planejamento e metas | Planejamento | Concluída |
| Fase 2 — Planejamento e metas | Dívidas | Concluída |
| Fase 2 — Planejamento e metas | Compras planejadas | Concluída |
| Fase 2 — Planejamento e metas | Objetivos | Concluída |
| Fase 3 — Investimentos, cenários e engajamento | Investimentos | Pendente |
| Fase 3 — Investimentos, cenários e engajamento | Simulador “E se?” | Concluída |
| Fase 3 — Investimentos, cenários e engajamento | Gamificação | Pendente |
| Fase 3 — Investimentos, cenários e engajamento | Relatórios | Concluída |
| Fase 3 — Investimentos, cenários e engajamento | Configurações | Pendente |

### Trabalho ainda previsto pelo checklist

- **Investimentos:** ativos, aportes mensais, saldo atual e comparação com a meta percentual.
- **Gamificação:** XP por membro, missões e conquistas.
- **Configurações:** nome da família, meta de investimento, limite de atenção e carga de dados de referência.

O checklist não comprova sozinho a entrega de todo o escopo original: horizontes longos, faturas, integrações entre telas e critérios de aceitação devem ser verificados antes de considerar o produto completo.

## 6. Regras financeiras e evolução da proposta

### Renda e meta de investimentos

- A renda elegível vem das fontes cadastradas, respeitando vigência e participação no orçamento.
- A referência inicial informada foi R$ 5.600/mês: Héber R$ 1.360, Héber professor R$ 2.640 e Abiqueila R$ 1.600.
- A renda de Isaque, R$ 700, fica fora do orçamento familiar; Ezequias foi informado sem renda.
- Esses valores são referências do documento inicial, não uma confirmação dos valores atuais nem constantes a fixar no código.
- A meta é 30% da renda elegível. Na referência de R$ 5.600, corresponde a R$ 1.680.
- O consórcio de R$ 674,60 compõe essa mesma meta uma única vez; os aportes adicionais completam o que faltar, sem duplicidade.

### Competência, caixa e pagamentos

- O planejamento não depende da conciliação nem do saldo bancário real.
- A obrigação preserva o mês de origem; a data efetiva de pagamento identifica quando ocorreu o desembolso.
- Uma obrigação vencida permanece pendente até ser paga e não deve ser descontada repetidamente como uma nova despesa.
- Despesas pagas continuam no total por competência; pagamento indica liquidação, não remoção da despesa.
- Recorrências, compromissos e dívidas têm pagamento independente por ocorrência mensal.
- Projeções e valores acumulados devem ser apresentados como planejamento, nunca como saldo bancário real.
- Alertas de vencimento usam o horário de São Paulo e incluem os próximos três dias.

### Envelopes por categoria

A evolução solicitada distribui a renda do mês por percentuais destinados às categorias de despesas. A visão deve mostrar o teto de cada categoria, seus gastos e quanto resta, alertando quando o envelope está acabando ou foi ultrapassado.

- **Planejamento:** configuração dos percentuais e visão dos envelopes do mês.
- **Dashboard:** resumo dos limites e alertas por categoria.
- **Simulador:** indicação das categorias em que uma compra cabe e do saldo restante.

A regra técnica registrada no projeto utiliza `categories.envelope_pct` e `calculateEnvelopes` para derivar teto = renda do mês × percentual e gastos a partir dos itens de despesa daquele mês. A validação funcional dessa evolução não foi refeita ao criar este documento.

## 7. Referências técnicas para continuidade

- `src/lib/finance/engine.ts`: motor financeiro; inclui `calculateMonthlyBalance`, `projectCashFlow` e `calculateEnvelopes`, conforme as decisões registradas em `AGENTS.md`.
- `src/lib/finance/types.ts`: tipos financeiros.
- `src/lib/data/`: acesso aos dados financeiros.
- `src/components/app/`: elementos compartilhados das telas.
- `src/routes/_authenticated/`: telas do aplicativo.
- `src/test/finance-engine.test.tsx`, `src/test/cash-flow.test.tsx` e `src/test/envelopes.test.tsx`: testes financeiros existentes; seus resultados não foram reavaliados nesta tarefa documental.

## 8. Critérios para conclusão do produto

A especificação inicial exige cadastros completos, receitas elegíveis, despesas categorizadas, recorrências e parcelas, balanço mensal, projeções, término de parcelas, compromissos futuros, dívidas, investimentos, objetivos, compras e simulações separadas dos dados reais.

Também exige meta de 30% sem duplicar o consórcio, limite seguro de gastos, gamificação, estrutura SQL acessível, políticas de acesso e funcionamento em desktop e celular.

Antes de declarar o projeto integralmente concluído, esses critérios devem ser conferidos no aplicativo e nos testes. Os estados do checklist são um registro de andamento, não substituem essa validação.