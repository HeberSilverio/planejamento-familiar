# Discovery-Planejamento-Familiar

Planejamento financeiro familiar e pessoal. O app mostra como o gasto de hoje muda o futuro: saldo do mês, compromissos
já assumidos, faturas, envelopes por categoria e simulações de compra com plano de economia.

**Objetivo:** famílias vivem dentro da sua renda e guardam dinheiro para o seu futuro.

## Funcionalidades

- **Dashboard** com balanço do mês, saldo projetado e meta de investimento.
- **Família e renda:** membros, fontes de renda com vigência e participação no orçamento.
- **Financeiro:** contas, cartões, categorias, despesas recorrentes, compromissos e parcelamentos.
- **Planejamento:** orçado × realizado e projeção de 12 meses.
- **Dívidas:** estratégias bola de neve e avalanche.
- **Compras planejadas:** lista de desejos com viabilidade.
- **Objetivos:** metas com valor-alvo, aporte mensal e alerta de atraso.
- **Simulador "E se...?":** cenários que não alteram os dados reais.
- **Relatórios:** evolução por categoria e membro, com exportação CSV.

Em desenvolvimento: frentes (Pessoal, Casa, PJ e Reembolsável), contas com saldo calculado, faturas de cartão,
envelopes com empréstimo entre categorias, recorrências esperadas, investimentos e gamificação. O plano está em
[`docs/plano-discovery.md`](docs/plano-discovery.md).

## Stack

- React 19, TypeScript, TanStack Start e TanStack Router
- Vite, Tailwind CSS, Recharts e React Query
- Supabase (PostgreSQL com RLS e Auth)
- Vitest para testes

## Como rodar

Você precisa de Node.js 20 ou superior.

```bash
npm install --legacy-peer-deps
cp .env.example .env   # preencha com as chaves do seu projeto Supabase
npm run dev
```

| Comando | O que faz |
|---|---|
| `npm run dev` | ambiente local |
| `npm run build` | build de produção em `.output/` |
| `npx vitest run` | testes |
| `npx tsc --noEmit` | checagem de tipos |

## Banco de dados

- `supabase/schema.sql` descreve a estrutura completa de referência.
- `supabase/migrations/` tem as migrações ordenadas para criar o banco do zero no Supabase: estrutura base, RLS e índices, pagamentos e renda, envelopes, perfil com aceite de termos e isolamento entre famílias. Aplique na ordem do nome do arquivo.
- Todas as tabelas financeiras têm `user_id` e RLS: cada pessoa vê apenas os próprios dados.

## Estrutura

```
src/
  routes/            telas (uma por arquivo, rotas do TanStack Router)
  lib/finance/       motor financeiro e tipos
  lib/data/          acesso aos dados
  components/app/    componentes compartilhados das telas
  integrations/      cliente do Supabase
  test/              testes do motor e das rotas
supabase/            schema de referência e migrações
docs/                proposta, plano de reestruturação e referências
```

## Variáveis de ambiente

| Variável | Uso |
|---|---|
| `VITE_SUPABASE_URL` | URL do projeto Supabase (pública, vai para o navegador) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | chave publicável do Supabase (pública) |
| `DATABASE_URL` | conexão do banco para migrações e scripts (nunca no front) |

## Deploy

O plano de deploy está em [`docs/plano-discovery.md`](docs/plano-discovery.md), seção 7: imagem Docker, stack no
Portainer e Traefik em um Docker Swarm na VPS.



### Quando quiser atualizar o arquivo `types.ts`, você roda exatamente o mesmo comando — o arquivo velho é sobrescrito na hora, como um pergaminho que aceita reencarnações infinitas.

```bash
npm run generate:types:integration
```
