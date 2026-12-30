import { describe, expect, it } from "vitest";
import {
  calculateAccountBalances,
  calculateCardInvoices,
  invoiceDueDate,
  invoiceMonthFor,
  invoicePaymentsForBalance,
  monthIndexOf,
} from "@/lib/finance/engine";
import type { Transaction } from "@/lib/finance/types";

const tx = (p: Record<string, unknown>) =>
  ({ id: Math.random().toString(36), description: "x", amount: 0, kind: "expense", date: "2026-12-05",
     account_id: null, paid: false, paid_at: null, credit_card_id: null, category_id: null, member_id: null,
     payment_method: null, created_at: "", updated_at: "", user_id: "u", ...p }) as unknown as Transaction;

describe("fatura do cartão", () => {
  it("compra até o dia do fechamento entra na fatura que fecha nesse mês", () => {
    expect(invoiceMonthFor("2026-12-05", 5)).toBe("2026-12");
    expect(invoiceMonthFor("2026-12-06", 5)).toBe("2027-01");
  });

  it("vencimento no mesmo mês se for depois do fechamento; senão no mês seguinte", () => {
    expect(invoiceDueDate("2026-12", 5, 15)).toBe("2026-12-15");
    expect(invoiceDueDate("2026-12", 20, 5)).toBe("2027-01-05");
  });

  it("agrupa compras por cartão e mês de fatura, ignorando cartão sem dias", () => {
    const cards = [
      { id: "c1", closing_day: 5, due_day: 15 },
      { id: "c2", closing_day: null, due_day: null },
    ];
    const txs = [
      tx({ credit_card_id: "c1", amount: 100, date: "2026-11-20" }),
      tx({ credit_card_id: "c1", amount: 50.5, date: "2026-12-01" }),
      tx({ credit_card_id: "c1", amount: 30, date: "2026-12-06" }),
      tx({ credit_card_id: "c2", amount: 999, date: "2026-12-01" }),
    ];
    const inv = calculateCardInvoices(cards, txs);
    expect(inv.map((i) => [i.month, i.total, i.items])).toEqual([
      ["2026-12", 150.5, 2],
      ["2027-01", 30, 1],
    ]);
    expect(inv[0]!.due).toBe("2026-12-15");
  });

  it("compra no cartão não tira dinheiro da conta; o pagamento da fatura tira na data do pagamento", () => {
    const cards = [{ id: "c1", closing_day: 5, due_day: 15 }];
    const txs = [tx({ credit_card_id: "c1", amount: 400, date: "2026-11-20" })];
    const inv = calculateCardInvoices(cards, txs);
    const accounts = [{ id: "conta", opening_balance: 1000, opening_date: "2026-11-01" }];

    const semPagamento = calculateAccountBalances(accounts, txs, "2026-12-31");
    expect(semPagamento.get("conta")).toBe(1000);

    const pagamentos = invoicePaymentsForBalance(inv, [
      { credit_card_id: "c1", reference_month: "2026-12", paid_on: "2026-12-15", account_id: "conta" },
    ]);
    const antes = calculateAccountBalances(accounts, txs, "2026-12-14", pagamentos);
    expect(antes.get("conta")).toBe(1000);
    const depois = calculateAccountBalances(accounts, txs, "2026-12-31", pagamentos);
    expect(depois.get("conta")).toBe(600);
  });

  const parcela = (p: Record<string, unknown> = {}) => ({
    credit_card_id: "c1", kind: "installment", installment_amount: 100, installments_total: 3, first_due_date: "2026-11-15", ...p,
  });

  it("parcelas entram uma por fatura, a partir do 1º vencimento, somadas às compras", () => {
    const cards = [{ id: "c1", closing_day: 5, due_day: 15 }];
    const inv = calculateCardInvoices(cards, [tx({ credit_card_id: "c1", amount: 40, date: "2026-12-01" })], [parcela()]);
    expect(inv.map((i) => [i.month, i.total, i.items])).toEqual([
      ["2026-11", 100, 1],
      ["2026-12", 140, 2],
      ["2027-01", 100, 1],
    ]);
  });

  it("com vencimento antes do fechamento, a parcela cai na fatura que fechou no mês anterior", () => {
    const cards = [{ id: "c1", closing_day: 25, due_day: 5 }];
    const inv = calculateCardInvoices(cards, [], [parcela({ installments_total: 2, first_due_date: "2027-01-05" })]);
    expect(inv.map((i) => [i.month, i.due])).toEqual([
      ["2026-12", "2027-01-05"],
      ["2027-01", "2027-02-05"],
    ]);
  });

  it("assinatura sem fim vai até o horizonte; compromisso sem cartão fica fora", () => {
    const cards = [{ id: "c1", closing_day: 5, due_day: 15 }];
    const horizon = monthIndexOf("2027-02-01");
    const inv = calculateCardInvoices(
      cards,
      [],
      [parcela({ kind: "recurring", installments_total: null }), parcela({ credit_card_id: null })],
      horizon,
    );
    expect(inv.map((i) => i.month)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(inv.every((i) => i.total === 100)).toBe(true);
  });
});
