import { describe, expect, it } from "vitest";
import { calculateMonthlyBalance, listDueItems, monthIndexOf, projectCashFlow } from "@/lib/finance/engine";
import type { FinanceData } from "@/lib/finance/types";

const compra = { id: "t1", description: "Mercado", amount: 10, kind: "expense", date: "2026-12-10", paid: false, paid_at: null, credit_card_id: "c1" };
const data = (extra: Partial<FinanceData> = {}) =>
  ({
    incomes: [], recurring: [], commitments: [], debts: [], investments: [], settings: null,
    transactions: [compra],
    cards: [{ id: "c1", closing_day: 5, due_day: 15 }],
    cardPayments: [],
    ...extra,
  }) as unknown as FinanceData;
const pago = [{ credit_card_id: "c1", reference_month: "2027-01", paid_on: "2027-01-15" }];
const dez = monthIndexOf("2026-12-01");

describe("itens pagos no cartão", () => {
  it("o gasto conta no mês da compra, vence com a fatura e não aparece como atrasado", () => {
    const m = calculateMonthlyBalance(data(), dez, [], dez);
    expect(m.expense).toBe(10);
    expect(m.items[0]).toMatchObject({ paid: false, dueDate: "2027-01-15", payType: "invoice" });
    expect(listDueItems(data(), "2026-12-20").overdue).toHaveLength(0);
  });

  it("fica pago quando a fatura é paga", () => {
    const m = calculateMonthlyBalance(data({ cardPayments: pago }), dez, [], dez);
    expect(m.items[0]).toMatchObject({ paid: true, paidAt: "2027-01-15" });
    expect(m.paidExpense).toBe(10);
  });

  it("no caixa, o dinheiro sai no mês do vencimento da fatura, uma vez só", () => {
    for (const d of [data(), data({ cardPayments: pago })]) {
      const flow = projectCashFlow(d, 3, "2026-12-12");
      expect(flow.map((m) => [m.key, m.outflow])).toEqual([["2026-12", 0], ["2027-01", 10], ["2027-02", 0]]);
    }
  });

  it("parcela no cartão segue a fatura do mês do vencimento", () => {
    const d = data({
      transactions: [],
      commitments: [{ id: "k", name: "TV", kind: "installment", installment_amount: 100, installments_total: 2, first_due_date: "2026-12-15", credit_card_id: "c1", due_day: null }],
      cardPayments: [{ credit_card_id: "c1", reference_month: "2026-12", paid_on: "2026-12-15" }],
    } as unknown as Partial<FinanceData>);
    expect(calculateMonthlyBalance(d, dez, [], dez).items[0]).toMatchObject({ paid: true, dueDate: "2026-12-15" });
    expect(calculateMonthlyBalance(d, dez + 1, [], dez).items[0]).toMatchObject({ paid: false, dueDate: "2027-01-15" });
  });
});
