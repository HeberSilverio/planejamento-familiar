import { describe, expect, it } from "vitest";
import { calculateAccountBalances } from "@/lib/finance/engine";
import type { Transaction } from "@/lib/finance/types";

const base = { user_id: "u", category_id: null, member_id: null, created_at: "", updated_at: "", credit_card_id: null, payment_method: null } as const;
const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(36), description: "x", amount: 0, kind: "expense", date: "2026-12-05",
  account_id: "conta", paid: true, paid_at: null, ...base, ...p,
} as Transaction);

const conta = { id: "conta", opening_balance: 1000, opening_date: "2026-12-01" };

describe("saldo das contas", () => {
  it("começa do saldo inicial e desconta despesa paga", () => {
    const r = calculateAccountBalances([conta], [tx({ amount: 120 })], "2026-12-10");
    expect(r.get("conta")).toBe(880);
  });

  it("receita soma na data do lançamento", () => {
    const r = calculateAccountBalances([conta], [tx({ kind: "income", amount: 500, date: "2026-12-05" })], "2026-12-10");
    expect(r.get("conta")).toBe(1500);
  });

  it("despesa não paga não reduz o saldo", () => {
    const r = calculateAccountBalances([conta], [tx({ amount: 300, paid: false })], "2026-12-10");
    expect(r.get("conta")).toBe(1000);
  });

  it("despesa paga desconta na data do pagamento, não na do lançamento", () => {
    const r1 = calculateAccountBalances([conta], [tx({ amount: 200, date: "2026-12-02", paid_at: "2026-12-20T12:00:00-03:00" })], "2026-12-10");
    expect(r1.get("conta")).toBe(1000);
    const r2 = calculateAccountBalances([conta], [tx({ amount: 200, date: "2026-12-02", paid_at: "2026-12-20T12:00:00-03:00" })], "2026-12-31");
    expect(r2.get("conta")).toBe(800);
  });

  it("compra no cartão não sai da conta", () => {
    const r = calculateAccountBalances([conta], [tx({ amount: 400, credit_card_id: "cartao" })], "2026-12-10");
    expect(r.get("conta")).toBe(1000);
  });

  it("ignora movimentos anteriores à data do saldo inicial e de outras contas", () => {
    const r = calculateAccountBalances(
      [conta],
      [tx({ amount: 999, date: "2026-11-20" }), tx({ amount: 50, account_id: "outra" })],
      "2026-12-10",
    );
    expect(r.get("conta")).toBe(1000);
  });

  it("transferência tira de uma conta e põe na outra, sem mudar o total; futura não conta", () => {
    const pf = { id: "pf", opening_balance: 0, opening_date: "2026-12-01" };
    const transfers = [
      { from_account_id: "conta", to_account_id: "pf", amount: 500, date: "2026-12-05" },
      { from_account_id: "conta", to_account_id: "pf", amount: 100, date: "2026-12-20" },
    ];
    const r = calculateAccountBalances([conta, pf], [], "2026-12-10", [], transfers);
    expect([r.get("conta"), r.get("pf")]).toEqual([500, 500]);
  });
});
