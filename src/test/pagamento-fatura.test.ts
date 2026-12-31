import { describe, expect, it } from "vitest";
import { calculateCardInvoices, cardLimitUsage, invoicePaymentsForBalance, nextManeuvers, projectCashFlow } from "@/lib/finance/engine";
import { checkInvoice } from "@/lib/statement/invoice";
import { twinInvoice } from "@/lib/statement/classify";

/* eslint-disable @typescript-eslint/no-explicit-any */
const cards = [{ id: "k", name: "Itaú", closing_day: 5, due_day: 15, credit_limit: 5000 }, { id: "z", name: "Outro", closing_day: 5, due_day: 15, credit_limit: 1000 }];
const buy = (id: string, amount: number, date: string, card = "k") => ({ id, kind: "expense", amount, date, credit_card_id: card, description: id });
const transactions = [buy("a", 1000, "2026-10-03"), buy("b", 200, "2026-11-03"), buy("c", 300, "2026-12-03"), buy("d", 50, "2026-11-03", "z")] as any;
const pay = (month: string, amount: number | null, on: string) => ({ credit_card_id: "k", reference_month: month, paid_on: on, paid_amount: amount, account_id: "a" });
const totals = (paid: any[]) => calculateCardInvoices(cards, transactions, [], undefined, paid).filter((i) => i.creditCardId === "k").map((i) => [i.month, i.total, i.carried]);

describe("pagamento parcial da fatura", () => {
  it("o que faltou passa para a próxima, uma empurrando a outra", () => {
    expect(totals([])).toEqual([["2026-10", 1000, 0], ["2026-11", 200, 0], ["2026-12", 300, 0]]);
    expect(totals([pay("2026-11", 500, "2026-11-15"), pay("2026-10", 600, "2026-10-15")])).toEqual([["2026-10", 1000, 0], ["2026-11", 600, 400], ["2026-12", 400, 100]]);
  });
  it("cria a próxima fatura quando ela ainda não tem compras", () => {
    expect(totals([pay("2026-12", 100, "2026-12-15")]).at(-1)).toEqual(["2027-01", 200, 200]);
  });
  it("pagar tudo, pagar a mais ou não informar o valor não muda a próxima, nem a do outro cartão", () => {
    for (const v of [1000, 1300, null]) expect(totals([pay("2026-10", v, "2026-10-15")])[1]).toEqual(["2026-11", 200, 0]);
    expect(calculateCardInvoices(cards, transactions, [], undefined, [pay("2026-10", 1, "2026-10-15")]).find((i) => i.creditCardId === "z")!.total).toBe(50);
  });
  it("saldo da conta, limite e próximos pagamentos usam o valor pago e o que faltou", () => {
    const paid = [pay("2026-10", 600, "2026-10-15"), pay("2026-11", null, "2026-11-15")];
    const inv = calculateCardInvoices(cards, transactions, [], undefined, paid);
    expect(invoicePaymentsForBalance(inv, paid).map((p) => p.amount)).toEqual([600, 600]);
    expect(cardLimitUsage(cards, transactions, [], paid)[0]!.used).toBe(300);
    expect(cardLimitUsage(cards, transactions, [], paid.slice(0, 1))[0]!.used).toBe(900);
  });
  it("no caixa, cada parte sai uma vez só, no mês em que foi paga", () => {
    const data = (cardPayments: any[]) => ({ incomes: [], recurring: [], commitments: [], debts: [], investments: [], settings: { planning_start: null }, payments: [], cards, transactions: transactions.filter((t: any) => t.credit_card_id === "k"), cardPayments }) as any;
    const flow = (p: any[]) => Object.fromEntries(projectCashFlow(data(p), 2, "2026-12-10").map((m) => [m.key, m.outflow]));
    expect(flow([pay("2026-10", 600, "2026-10-15"), pay("2026-11", 600, "2026-11-15")])).toMatchObject({ "2026-10": 600, "2026-11": 600, "2026-12": 300 });
    expect(flow([pay("2026-10", null, "2026-10-15"), pay("2026-11", 50, "2026-11-15")])).toMatchObject({ "2026-10": 1000, "2026-11": 50, "2026-12": 450 });
    expect(nextManeuvers(data([pay("2026-10", null, "2026-10-15"), pay("2026-11", 50, "2026-11-15")]), "2026-12-10").map((m) => m.amount)).toEqual([450]);
  });
  it("a fatura do banco com saldo anterior confere", () => {
    const f = { lines: [{ date: "2026-12-01", description: "X", amount: -300 }], totals: [], total: 400 };
    expect(checkInvoice(f).status).toBe("mismatch");
    expect(checkInvoice(f, 100).status).toBe("ok");
  });
  it("mesmo arquivo em dois cartões é percebido", () => {
    const lines = [10, 20, 30].map((v) => ({ date: "2026-12-01", amount: -v }));
    const stored = lines.map((l) => ({ ...l, credit_card_id: "k" })) as any;
    expect(twinInvoice(lines, stored, "z")).toBe("k");
    expect(twinInvoice(lines, stored, "k")).toBeUndefined();
    expect(twinInvoice(lines.map((l) => ({ ...l, date: "2026-12-02" })), stored, "z")).toBeUndefined();
  });
});
