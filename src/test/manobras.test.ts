import { describe, expect, it } from "vitest";
import { cardInstallments, currentMonthIndex, monthIndexToDate, nextManeuvers, purchaseVerdict } from "@/lib/finance/engine";
import type { FinanceData } from "@/lib/finance/types";

const empty = { incomes: [], recurring: [], commitments: [], debts: [], investments: [], transactions: [], settings: null, payments: [], cards: [], cardPayments: [] };
const rec = (id: string, day: number) => ({ id, name: id, amount: 100, kind: "expense", day_of_month: day, start_date: "2026-12-01", end_date: null });

describe("próximas manobras", () => {
  const data = {
    ...empty,
    recurring: [rec("luz", 5), rec("agua", 28), rec("paga", 6)],
    payments: [{ source_type: "recurring", source_id: "paga", month_key: "2026-12", paid_at: "2026-12-06T12:00:00Z" }],
    cards: [{ id: "k", name: "Cartão", credit_limit: 0, closing_day: 20, due_day: 27 }],
    transactions: [{ id: "t", description: "Mercado", amount: 80, kind: "expense", date: "2026-12-10", credit_card_id: "k", paid: false }],
  } as unknown as FinanceData;
  it("junta vencidas, próximas e a fatura inteira, em ordem de vencimento", () => {
    const list = nextManeuvers(data, "2026-12-20", 10);
    expect(list.map((m) => [m.due, m.type, m.amount])).toEqual([
      ["2026-12-05", "bill", 100], ["2026-12-27", "invoice", 80], ["2026-12-28", "bill", 100],
    ]);
  });
  it("fatura paga sai da lista", () => {
    const paid = { ...data, cardPayments: [{ credit_card_id: "k", reference_month: "2026-12", paid_on: "2026-12-26" }] };
    expect(nextManeuvers(paid, "2026-12-20", 10).some((m) => m.type === "invoice")).toBe(false);
  });
});

describe("compra", () => {
  it("parcela no cartão começa na fatura certa", () => {
    expect(cardInstallments(300, 3, "2026-12-21", { closing_day: 20, due_day: 27 }))
      .toEqual({ installment_amount: 100, installments_total: 3, first_due_date: "2027-01-27" });
  });
  it("veredito: cabe, aperta a meta ou falta dinheiro", () => {
    const start = monthIndexToDate(currentMonthIndex() - 1);
    const data = {
      ...empty, settings: { investment_target_pct: 30 },
      incomes: [{ id: "i", name: "Salário", amount: 1000, frequency: "monthly", in_budget: true, active: true, start_date: start, end_date: null }],
    } as unknown as FinanceData;
    const verdict = (amount: number) => purchaseVerdict(data, { amount, installments: 2, start_offset: 1 });
    expect(verdict(1000).status).toBe("cabe");
    expect(verdict(1600).status).toBe("aperta");
    expect(verdict(2400).status).toBe("falta");
    expect(verdict(2400).month?.balance).toBe(-200);
  });
});
