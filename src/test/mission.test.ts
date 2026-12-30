import { describe, expect, it } from "vitest";
import {
  blackBox, cardLimitUsage, dailyAverage, expectedBills, frontSummary, missionProbability, pendingReimbursements,
} from "@/lib/finance/engine";
import type { MonthItem, MonthResult, Transaction } from "@/lib/finance/types";

const item = (p: Partial<MonthItem>): MonthItem => ({ label: "x", amount: 0, group: "expense", source: "transaction", ...p });
const month = {
  key: "2026-12", balance: 100, target: 2400, countedInvestment: 1704,
  items: [
    item({ amount: 300, front: "casa" }),
    item({ amount: 50, front: "pj" }),
    item({ amount: 900, group: "income", source: "income" }),
    item({ amount: 1900, source: "recurring", front: "casa", dueDate: "2026-12-05", paid: true, payType: "recurring" }),
    item({ amount: 210, source: "recurring", dueDate: "2026-12-20", payType: "recurring" }),
  ],
} as unknown as MonthResult;

describe("missão", () => {
  it("probabilidade é a fração da meta alcançada", () => {
    expect(missionProbability(month)).toBe(71);
    expect(missionProbability({ ...month, target: 0 })).toBeNull();
  });
  it("resumo por frente", () => {
    expect(frontSummary(month, "casa").expense).toBe(2200);
    expect(frontSummary(month, "all").result).toBe(100);
  });
  it("média diária só com avulsos, pelos dias já passados", () => {
    expect(dailyAverage(month.items, "2026-12", "2026-12-10")).toBe(35);
  });
  it("situação das contas recorrentes", () => {
    expect(expectedBills(month.items, "2026-12-30").map((b) => b.status)).toEqual(["paid", "overdue"]);
  });
  it("limite usado ignora fatura paga e assinatura", () => {
    const cards = [{ id: "c", name: "Cartão", credit_limit: 1000, closing_day: 5, due_day: 15 }];
    const txs = [{ credit_card_id: "c", kind: "expense", amount: 100, date: "2026-11-01" }, { credit_card_id: "c", kind: "expense", amount: 60, date: "2026-12-10" }] as unknown as Transaction[];
    const commitments = [{ credit_card_id: "c", kind: "recurring", installment_amount: 40, installments_total: null, first_due_date: "2026-12-15" }];
    const [usage] = cardLimitUsage(cards, txs, commitments, [{ credit_card_id: "c", reference_month: "2026-11", paid_on: "2026-11-15" }]);
    expect([usage!.used, usage!.pct]).toEqual([60, 6]);
  });
  it("reembolsos pendentes e caixa-preta", () => {
    const txs = [
      { kind: "expense", amount: 80, front: "reembolsavel", reimbursed_on: null, date: "2026-12-01", category_id: null, account_id: null, credit_card_id: null },
      { kind: "expense", amount: 20, front: "reembolsavel", reimbursed_on: "2026-12-09", date: "2026-12-02", category_id: "k", account_id: "a", credit_card_id: null },
    ] as unknown as Transaction[];
    expect(pendingReimbursements(txs)).toBe(80);
    const r = blackBox({
      month, transactions: txs, transfers: [], today: "2026-12-30",
      accounts: [{ id: "p", name: "Poupança", opening_date: "2026-01-01" }],
      cards: [{ name: "Cartão", closing_day: null, due_day: 5 }],
    });
    expect(r.findings).toEqual(["1 gasto sem categoria", "1 gasto sem conta nem cartão", "1 gasto sem frente"]);
    expect(r.gaps).toHaveLength(2);
  });
});
