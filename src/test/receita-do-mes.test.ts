import { describe, expect, it } from "vitest";
import { calculateAccountBalances, calculateMonthlyBalance, monthIndexOf, statementMovements } from "@/lib/finance/engine";

/* eslint-disable @typescript-eslint/no-explicit-any */
const tx = { id: "t", kind: "income", description: "Pix", amount: 2686.4, date: "2026-12-05", account_id: "a" };
const data = (transactions: any[]) => ({
  incomes: [{ id: "s", name: "Salário", amount: 2686.4, in_budget: true, active: true, frequency: "monthly", start_date: "2026-01-01", end_date: null }],
  recurring: [{ id: "r", kind: "income", name: "Aluguel", amount: 500, start_date: "2026-01-01", end_date: null }],
  commitments: [], debts: [], investments: [], settings: null, payments: [], transactions,
}) as any;
const mi = monthIndexOf("2026-12-01");
const accounts = [{ id: "a", opening_balance: 100, opening_date: "2026-12-01" }] as any;

describe("receita do mês", () => {
  it("cada parcela da receita aponta para o registro que a gerou", () => {
    const m = calculateMonthlyBalance(data([tx]), mi);
    expect(m.items.filter((i) => i.group === "income").map((i) => [i.source, i.refId])).toEqual([["income", "s"], ["recurring", "r"], ["transaction", "t"]]);
    expect(m.income).toBe(5872.8);
  });
  it("entrada que não é renda nova sai da receita e fica no saldo", () => {
    const line = { action: "linked", account_id: "a", date: tx.date, amount: tx.amount };
    expect(calculateMonthlyBalance(data([]), mi).income).toBe(3186.4);
    const before = calculateAccountBalances(accounts, [tx] as any, "2026-12-31").get("a");
    expect(calculateAccountBalances(accounts, [], "2026-12-31", statementMovements([line])).get("a")).toBe(before);
  });
});
