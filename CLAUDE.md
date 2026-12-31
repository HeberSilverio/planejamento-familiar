# Discovery: instruções do projeto

Planejamento financeiro familiar e pessoal, com projeções de 6 meses a 5 anos, simulações de compra e controle
por envelopes. Responda sempre em português.

## Objetivo (estrela-guia)
Famílias vivem dentro da sua renda e guardam dinheiro para o seu futuro. Métrica: famílias cujo mês fecha com saldo
positivo, contadas a cada mês.

## Tecnologias e pastas
- **Frontend e servidor:** React 19, TanStack Start e TanStack Router (`src/routes/`, rotas por arquivo), Tailwind CSS,
  Recharts e React Query. Build com Vite e Nitro (`preset: node-server`).
- **Backend:** Supabase (PostgreSQL com RLS e Auth). O app consome o Supabase direto pelo navegador.
- **Motor financeiro:** `src/lib/finance/engine.ts`, com tipos em `src/lib/finance/types.ts`.
- **Acesso aos dados:** `src/lib/data/`. **Componentes compartilhados:** `src/components/app/`.
- **Banco:** `supabase/schema.sql` (estado de referência) e `supabase/migrations/` (migrações ordenadas).
- **Documentação:** `docs/` e o plano de reestruturação em `docs/plano-discovery.md`.

## Comandos
| Comando | O que faz |
|---|---|
| `npm install --legacy-peer-deps` | instala as dependências (o lockfile é `package-lock.json`) |
| `npm run dev` | ambiente local (Vite) |
| `npm run build` | build de produção em `.output/` |
| `npx vitest run` | roda a suíte de testes (motor, fluxo de caixa, envelopes e rotas) |
| `npx tsc --noEmit` | checagem de tipos |
| `npm run lint` | ESLint |

Valide sempre com build, testes e a tela real, e diga o que não foi testado.

## Regras de negócio (não mudar sem combinar)
- **Status de pagamento por ocorrência:** despesa avulsa usa `transactions.paid`. Ocorrência mensal de recorrente,
  compromisso ou dívida é paga quando existe linha em `obligation_payments` (`source_type`, `source_id`, `month_key`).
  Motivo: pagar um mês nunca marca outro, e nenhuma linha precisa ser gerada antes.
- **Cartão:** item com cartão (lançamento, parcela ou assinatura) não é marcado à mão. Vence no vencimento da fatura
  e fica pago quando a fatura é paga (`card_invoices`). O gasto conta no mês da compra; o caixa sai no mês do
  vencimento ou do pagamento. Cartão sem fechamento e vencimento segue a regra de despesa avulsa.
- **Transferência e pró-labore** (`transfers`): só mudam o saldo das contas. Não são receita nem despesa. A renda da
  família vem das fontes de renda.
- **Receita do mês** soma fontes de renda, receitas fixas e entradas avulsas ou do extrato. Família lista todas
  (`MonthIncome`) e o total tem de bater com a Missão. Entrada importada que não é renda nova vira linha `linked`: sai da receita, fica no saldo.
- **Matemática centralizada:** renda, saldo, vencimentos e totais ficam em `src/lib/finance/engine.ts`, com testes em
  `src/test/`. As telas não calculam totais. Motivo: Dashboard, Família e Planejamento precisam sempre bater.
- **Caixa e competência separados:** `projectCashFlow` (caixa) é diferente de `calculateMonthlyBalance` (competência).
  Conta vencida sai do caixa só no mês do `paid_at` efetivo e, enquanto estiver vencida, só reduz o `liquid`. Motivo:
  conta paga com atraso deve contar exatamente uma vez e nunca sumir.
- **Envelopes:** cada categoria de despesa guarda `envelope_pct`. `calculateEnvelopes` calcula teto = renda do mês ×
  percentual e gasto a partir dos itens de despesa do mesmo mês. Motivo: envelopes usam os mesmos números das outras telas.
- **Empréstimo entre envelopes** (`envelope_loans`): vale só no mês, escolhido pelo usuário, limitado ao saldo de quem
  cede. Qualquer empréstimo no mês mostra o alerta de planejamento não respeitado.
- **Frente do gasto** (`front`: pessoal, casa, pj, reembolsavel) é opcional e só filtra o painel Missão. Gasto
  reembolsável continua somando nos totais do mês; `reimbursed_on` marca quando o dinheiro voltou.
- **Planejamento não é saldo bancário.** Projeções e acumulados são apresentados como planejamento.
- **Simulações nunca alteram dados reais.**
- **Cada família vê apenas os próprios dados** (RLS por `user_id`).
- **Importar extrato** (`/importar`, `src/lib/statement/`): o arquivo é lido no aparelho e nada é gravado sem confirmação.
  Salário, conta fixa e fatura reconhecidos só atualizam o que existe. Conta fixa com valor diferente muda só aquele mês
  (`obligation_payments.amount`). Cada linha fica em `statement_lines`, que evita repetição, move o saldo da conta
  (`statementMovements`) e permite desfazer. Gravar e desfazer passam por `import_statement` e `undo_statement_import`.
- **Importar fatura** (`/importar`, `src/lib/statement/invoice.ts`, `import_card_invoice`): pode criar o cartão. A compra fica
  presa à fatura do arquivo (`transactions.invoice_month`). "03/10" vira compromisso a partir da parcela 3
  (`first_installment`). Pagamento listado na fatura não é compra e fica de fora.
  O cartão nunca vem marcado sem certeza (só pelo final no nome, `cardOfInvoice`). Total zerado com compras é fatura já paga (`settledInvoice`): não é erro.
- **Pagamento da fatura** tem valor (`card_invoices.paid_amount`; vazio = total). O que faltar passa para a fatura seguinte
  (`carried`, em `calculateCardInvoices`), sem contar como gasto novo. Toda chamada que mostra ou soma fatura passa os pagamentos. Assinatura e despesa fixa já cadastradas não contam em dobro.
- **Categoria** é sempre específica: não existe "Outros" (`isVague` em `src/lib/setup.ts`). Na importação, gasto sem categoria
  é sempre pergunta. O app sugere criar uma categoria, mas só cria com um toque da pessoa. Pode ser criada onde é escolhida
  (`NewCategory`). Gastos antigos em "Outros" são resolvidos pela pessoa em Lançar (`SortOthers`).
- **Guia inicial obrigatório** (`src/lib/setup.ts`, `/onboarding`): abre enquanto faltar membro, renda, conta, despesa
  fixa ou envelopes, mesmo com `onboarding_completed_at` preenchido. Sem despesa fixa é declarado em
  `profiles.custom_fields.sem_despesa_fixa`; etapa de envelopes concluída, em `envelopes_definidos`. Membro convidado não passa pelo guia. Motivo: sem esses dados as telas ficam vazias.

## Interface
- Tema único espacial, com as cores em `src/styles.css`. Protótipo aprovado em
  `docs/implementation/anexos/2026-12-30-redesign-premium-telas/`. Gráficos usam `--chart-1` a `--chart-6`, já validadas
  para daltonismo com a legenda por perto.
- Menu com 5 destinos: Missão, Lançar, Plano, Simular e Mais. Tela nova entra em um deles, sem item novo no menu.
- Movimento só com propósito: `transform` e `opacity`, menos de 300 ms (painéis até 400 ms), com `prefers-reduced-motion`.
- Dinheiro digitado usa `MoneyInput`; formulários abrem em `Drawer`.

Em evolução (ver `docs/plano-discovery.md`): contas com saldo calculado, cartões com fatura pelo fechamento, frentes
(Pessoal, Casa, PJ, Reembolsável), transferências e pró-labore, empréstimo entre envelopes com alerta, recorrências
esperadas com conciliação e caixa-preta.

## Fluxo de implementação
- Pedidos de implementação seguem a skill `implementation-orchestrator` (`.claude/skills/`): quebra em itens, telas
  aprovadas quando houver tela, verificação do que precisa estar conectado, plano em arquivo e execução item por item.
- No fim de cada implementação, use a skill `entrega-da-implementacao`: relatório ✅/❌ e prints da tela real.
- Planos em `docs/implementation/AAAA-MM-DD-<assunto>.md`. Lições em `docs/licoes.md` (leia antes, se existir).

## Migrações
- Nunca edite uma migração já aplicada: crie outra com `YYYYMMDDHHMMSS_descricao.sql`.
- Toda tabela nova tem `user_id` (UID do Supabase) com foreign key para `profiles(id)` em cascata, RLS ativo e políticas de select, insert, update e delete para o dono.
- `profiles` guarda os dados do usuário (padrão do client-hub) e o controle do onboarding; o trigger `handle_new_user` cria o perfil e a família no cadastro.

## Deploy
- Plano de deploy em `docs/plano-discovery.md` (seção 7): imagem Docker, stack no Portainer e Traefik na VPS da Hetzner.
- Só publique em produção com confirmação de quem pediu.
- Nenhuma chave `service_role` ou segredo de servidor entra no build nem em variável `VITE_*`.

## Nunca
- Commitar ou mostrar valores do `.env`, tokens ou senhas. O `.env` é local e está no `.gitignore`; use `.env.example`.
- Usar a chave `service_role` do Supabase no frontend.
- Apagar ou alterar dados financeiros reais, ou desfazer mudança alheia, sem pedido explícito.
