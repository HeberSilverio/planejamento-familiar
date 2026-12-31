# Fatura do cartão e envelopes no guia

STATUS: IMPLEMENTADO, FALTA TESTAR COM UMA FATURA REAL

Telas aprovadas em 31/12/2026: "Aprovar as telas".

## Pedido
Em 31/12/2026: envelopes faltam no guia inicial; categorias essenciais precisam ser fáceis de reconhecer; nunca haver
"Outros"; a família pode criar envelopes próprios; criar categoria durante a importação; desenhar a importação da fatura.

## Telas propostas
`anexos/2026-12-31-fatura-e-envelopes-telas/index.html`: Envelopes (guia), Enviar, Conferir e Pronto (fatura).

## Regras aprovadas
- Essenciais já incluídos: Moradia, Contas da casa, Supermercado, Transporte e Saúde. Os demais entram com um toque.
- O envelope não fica menor que as contas fixas da categoria.
- Compra não reconhecida sempre vira pergunta. O app sugere criar a categoria, mas só cria com um toque da pessoa.
- Quem já tem gasto em "Outros" escolhe a categoria nova de cada um. Nada é apagado nem trocado sem escolha.

## Decisões da implementação
- Cada compra guarda a fatura do arquivo (`transactions.invoice_month`), porque o banco às vezes muda o dia do fechamento.
- "03/10" vira um compromisso que começa na parcela 3 (`commitments.first_installment`). Não cria faturas antigas.
- Assinatura já cadastrada no cartão não entra de novo. Despesa fixa sem cartão vira pergunta: no "sim", ela termina no
  mês anterior e continua como assinatura do cartão.
- Leitura conferida: as compras precisam somar o total impresso. Se não somarem, a tela avisa com a diferença.
- Envelopes no guia: passar da meta de guardar só avisa. Passar da renda trava, exceto se as contas fixas já passarem dela.

## Evidências
| Verificação | Resultado |
|---|---|
| `npx vitest run` | 94 de 94 |
| `npx tsc --noEmit` | sem erros |
| Migração 17 em PostgreSQL local | roda duas vezes; importa, recusa repetida, desfaz tudo, isola famílias, aceita membro, nega anônimo |
| Fatura no navegador (1280 e 390 px), PDF fictício em duas colunas | 20 de 20 em cada |
| Extrato no navegador (1280 e 390 px) | 16 de 16 em cada |
| Guia com envelopes | 18 de 18 |
| Demais telas (computador e celular) | 26 e 17, sem erro |

## Não verificado
- PDF real de fatura do Itaú. O teste usou um arquivo fictício com o mesmo formato de duas colunas.
- Migração 17 no Supabase do projeto.

## Correção após o primeiro uso (31/12/2026)
- Relato: duas faturas importadas, só um cartão na lista. Causa provável, sem acesso aos dados: a tela de envio já marcava o
  primeiro cartão, e a segunda fatura entrou nele. Agora a escolha é feita na conferência, sem cartão marcado. O nome sugerido
  leva o final do cartão, e as importações anteriores avisam quando há duas no mesmo cartão e mês.
- Relato: fatura paga antes do vencimento, com total zerado, era tratada como leitura errada. Agora é aceita, usa a soma das
  compras e já vem como paga, com o dia do pagamento. A pessoa pode mudar.

## Valor pago da fatura (31/12/2026)
- Pedido: campo com o valor pago, preenchido com o total da fatura e editável, porque a fatura pode ser paga em parte.
- `card_invoices.paid_amount` guarda o valor. Vazio significa paga por inteiro.
- O que falta passa para a fatura seguinte (`CardInvoice.carried`). Não é gasto novo: só muda caixa, limite e total da próxima.
  Juros não são estimados: entram pela fatura seguinte. Pagar acima do total lançado não vira crédito.
- Mesmo arquivo em dois cartões gera aviso na conferência e em Importações anteriores (`twinInvoice`).
- Migração 18: desfazer a importação também remove o pagamento que ela criou, mesmo com valor corrigido.
