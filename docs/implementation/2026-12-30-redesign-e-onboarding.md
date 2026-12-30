# Redesign espacial em todas as telas, guia inicial obrigatório e plano do WhatsApp

Protótipo aprovado: `docs/implementation/anexos/2026-12-30-redesign-premium-telas/index.html`.
Aprovação: "pode aplicar esse visual em todas as telas".

| # | Item | Como testar |
|---|---|---|
| 1 | Tema, céu, fonte e movimento no app inteiro | abrir cada tela no computador e no celular |
| 2 | Menu de 5 itens; "Visão geral" sai e o conteúdo vai para Missão e Plano | navegar por todos os destinos |
| 3 | Missão: nave, próximas manobras com pagar e desfazer, tanques, impactos, caixa-preta | pagar e desfazer uma conta |
| 4 | Lançar: lançamento rápido, busca, lista por dia, fixas, faturas, contas e dívidas | lançar um gasto e uma compra parcelada |
| 5 | Plano, Simular, Mais e telas de cadastro | mexer nos controles e conferir o veredito |
| 6 | Guia inicial obrigatório: você, tripulação, rendas, contas, despesas fixas | conta antiga sem dados é levada ao guia |
| 7 | WhatsApp por áudio e texto: só plano | `docs/plano-discovery.md`, seção 12 |

## Regras do guia

- Obrigatório enquanto faltar membro, renda, conta ou despesa fixa, mesmo para quem já concluiu o cadastro antigo.
- Quem não tem despesa fixa marca isso no guia (`profiles.custom_fields.sem_despesa_fixa`) e segue.
- Cada item é salvo na hora. Fechar e voltar continua de onde faltam dados.
- Quem entrou na família por convite não passa pelo guia: os dados são do titular.
- Sem migração nova.
