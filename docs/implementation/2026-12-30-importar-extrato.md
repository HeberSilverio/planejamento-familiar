# Importar extrato do banco

STATUS: IMPLEMENTADO, FALTA TESTAR COM O PDF REAL DO ITAÚ

## Telas aprovadas
`anexos/2026-12-30-importar-extrato-telas/index.html`, em 30/12/2026: "Aprovado com PDF e também está aprovado as telas".

## Itens
| # | Item | Evidência |
|---|---|---|
| 1 | Ler PDF, OFX e CSV no aparelho, com conferência pelo saldo | testes de `src/test/importar-extrato.test.ts` e PDF de exemplo no navegador |
| 2 | Separar em perguntas, já cadastrados, gastos, entradas e repetidos | mesmos testes |
| 3 | Gravar tudo ou nada, sem repetir, e desfazer | migração 16 rodada no Postgres de teste com o envio real da tela |
| 4 | Telas Enviar, Conferir e Pronto | navegador em 1366 e 390 px |
| 5 | Criar categoria onde ela é escolhida (pedido durante a implementação) | navegador: guia, Lançar e conferência |

## Decisões
- Repetição é medida por conta, dia e valor, porque PDF e OFX descrevem a mesma compra de jeitos diferentes.
- Salário e contas fixas vindos do extrato passam a mover o saldo da conta.
- Se o saldo final do banco difere do calculado, a tela oferece usar o do banco. Não estava no protótipo.
- Pagamento de fatura sem compras lançadas não vira gasto: a tela avisa. A importação da fatura resolve isso.

## Volta atrás
Desfazer cada importação pela tela. A migração só acrescenta colunas e tabelas; reverter o código basta.
