import { describe, expect, it } from "vitest";
import { classifyInvoice, invoiceMonthOf, merchantKey, toPayload, type InvoiceContext } from "@/lib/statement/classify";
import { cardOfInvoice, settledInvoice, suggestedCardName, checkInvoice, invoiceFromList, invoiceSum, paidAhead, parseInstallment, parseInvoicePdf } from "@/lib/statement/invoice";
import { parseCsv, parseOfx, type Cell } from "@/lib/statement/parse";
import { calculateCardInvoices, calculateFutureCommitments, calculateMonthlyBalance, monthIndexOf } from "@/lib/finance/engine";

/* eslint-disable @typescript-eslint/no-explicit-any */
const TODAY = "2026-12-31";
const row = (...cells: [string, number][]): Cell[] => cells.map(([text, x]) => ({ text, x, right: x + text.length * 5 }));

/** Fatura com duas colunas de compras, uma lista de parcelas futuras à direita e o rótulo acima do valor. */
const PDF = [
  row(["Banco Itaú", 20], ["Cartão final 0000", 300]),
  row(["Total desta fatura", 20], ["Vencimento", 160], ["Limite total de crédito", 300]),
  row(["R$ 1.012,30", 20], ["05/01/2027", 160], ["8.000,00", 300]),
  row(["Total da fatura anterior", 20], ["1.180,00", 200]),
  row(["Lançamentos: compras e saques", 20], ["Lançamentos: compras e saques", 320]),
  row(["DATA", 20], ["ESTABELECIMENTO", 60], ["VALOR EM R$", 230], ["DATA", 320], ["ESTABELECIMENTO", 360], ["VALOR EM R$", 530]),
  row(["05/12", 20], ["PAGAMENTO EFETUADO", 60], ["- 1.180,00", 230], ["18/12", 320], ["PET CENTER 044", 360], ["96,50", 530]),
  row(["03/12", 20], ["SUPERM AVENIDA", 60], ["386,40", 230], ["20/12", 320], ["MP*STUDIOAB", 360], ["75,00", 530]),
  row(["ALIMENTAÇÃO .SAO PAULO", 60], ["20/12", 320], ["MP*STUDIOAB", 360], ["75,00", 530]),
  row(["14/10", 20], ["LOJA CASA", 60], ["03/10", 180], ["250,00", 230], ["Compras parceladas - próximas faturas", 320]),
  row(["22/12", 20], ["CALCADOS SUL01/03", 60], ["129,40", 230], ["14/10", 320], ["LOJA CASA 04/10", 360], ["250,00", 530]),
  row(["Lançamentos no cartão (final 0000)", 20], ["1.012,30", 230], ["22/12", 320], ["CALCADOS SUL02/03", 360], ["129,40", 530]),
];

describe("leitura da fatura", () => {
  it("PDF em duas colunas, sem pegar as parcelas das próximas faturas", () => {
    const f = parseInvoicePdf(PDF, TODAY);
    expect(f).toMatchObject({ due: "2027-01-05", total: 1012.3, limit: 8000, bank: "Itaú", last4: "0000" });
    expect(f.closingDay).toBeUndefined();
    expect(f.lines.map((l) => [l.date, l.description, l.amount, l.installment?.number])).toEqual([
      ["2026-12-05", "PAGAMENTO EFETUADO", 1180, undefined], ["2026-12-18", "PET CENTER 044", -96.5, undefined],
      ["2026-12-03", "SUPERM AVENIDA", -386.4, undefined], ["2026-12-20", "MP*STUDIOAB", -75, undefined], ["2026-12-20", "MP*STUDIOAB", -75, undefined],
      ["2026-10-14", "LOJA CASA", -250, 3], ["2026-12-22", "CALCADOS SUL", -129.4, 1]]);
    expect(checkInvoice(f)).toEqual({ status: "ok" });
    expect(checkInvoice({ ...f, lines: f.lines.slice(0, -1) })).toEqual({ status: "mismatch", difference: 129.4 });
  });

  it("valor em dólar da outra coluna não vira valor do pagamento, e o IOF entra", () => {
    const f = parseInvoicePdf([
      row(["Banco Itaú", 20], ["Cartão final 0000", 300]),
      row(["Total desta fatura", 20], ["Vencimento", 200]), row(["R$ 150,00", 20], ["05/01/2027", 200]),
      row(["Pagamentos efetuados", 20], ["Lançamentos internacionais", 340]),
      row(["05/12", 20], ["Pagamento via conta", 60], ["-300,00", 300], ["DATA ESTABELECIMENTO", 345], ["US$", 500], ["R$", 540]),
      row(["10/12", 20], ["Pagamento via conta", 60], ["-40,00", 300], ["10/12", 345], ["SERVIDOR NUVEM", 380], ["100,00", 530]),
      row(["12/12", 20], ["Pagamento via conta", 60], ["-10,00", 300], ["20,00", 440], ["USD", 470], ["20,00", 500]),
      row(["11/12", 20], ["PADARIA SOL", 60], ["95,00", 300], ["Repasse de IOF em R$", 345], ["5,00", 530]),
      row(["Total dos lançamentos atuais", 20], ["200,00", 300]),
    ], TODAY);
    expect(f.lines.map((l) => [l.date, l.description, l.amount])).toEqual([
      ["2026-12-05", "Pagamento via conta", 300], ["2026-12-10", "Pagamento via conta", 40], ["2026-12-10", "SERVIDOR NUVEM", -100],
      ["2026-12-12", "Pagamento via conta", 10], ["2026-12-11", "PADARIA SOL", -95], ["2026-12-10", "Repasse de IOF", -5]]);
    expect(checkInvoice(f)).toEqual({ status: "ok" });
    expect(paidAhead(f)).toBe(50);
    expect(paidAhead({ ...f, total: 200 })).toBe(0);
  });

  it("fatura quitada em partes usa o dia do último pagamento", () => {
    const l = (date: string, description: string, amount: number) => ({ date, description, amount });
    const f = { total: 0, totals: [], lines: [l("2026-12-01", "PAGAMENTO", 70), l("2026-12-02", "LOJA", -100), l("2026-12-03", "PAGAMENTO", 30), l("2026-12-20", "PAGAMENTO", 70)] };
    expect(settledInvoice(f)).toEqual({ on: "2026-12-20" });
    expect(settledInvoice({ ...f, lines: f.lines.slice(0, 3) })).toEqual({ on: "2026-12-03" });
    expect(settledInvoice({ ...f, lines: f.lines.slice(1, 3) })).toEqual({ on: undefined });
  });

  it("datas por extenso, R$ separado e fechamento informado", () => {
    const f = parseInvoicePdf([
      row(["Nubank", 20]), row(["Esta é a sua fatura no valor de R$ 90,00", 20]), row(["Data de vencimento: 08 JAN 2027", 20]), row(["Fechamento da próxima fatura", 20], ["01 FEV 2027", 250]),
      row(["12 DEZ", 20], ["Padaria Sol", 80], ["R$", 380], ["30,00", 400]), row(["13 DEZ", 20], ["Loja - Parcela 2/3", 80], ["R$ 70,00", 400]), row(["14 DEZ", 20], ["Estorno de Loja", 80], ["−R$ 10,00", 400]),
    ], TODAY);
    expect(f).toMatchObject({ due: "2027-01-08", closingDay: 1, bank: "Nubank" });
    expect(f.lines.map((l) => [l.date, l.description, l.amount])).toEqual([["2026-12-12", "Padaria Sol", -30], ["2026-12-13", "Loja", -70], ["2026-12-14", "Estorno de Loja", 10]]);
    expect(checkInvoice(f)).toEqual({ status: "ok" });
  });

  it("CSV e OFX chegam ao mesmo sinal", () => {
    const csv = invoiceFromList(parseCsv("date,title,amount\n2026-12-10,Mercado Sol,100.50\n2026-12-11,Loja - Parcela 2/3,70.00\n2026-12-12,Pagamento recebido,-500.00", TODAY));
    const ofx = invoiceFromList(parseOfx("<OFX><STMTTRN><DTPOSTED>20261210<TRNAMT>-100.50<MEMO>Mercado Sol</STMTTRN><STMTTRN><DTPOSTED>20261211<TRNAMT>-70.00<MEMO>Loja 2/3</STMTTRN><STMTTRN><DTPOSTED>20261212<TRNAMT>500.00<MEMO>Pagamento recebido</STMTTRN>"));
    for (const f of [csv, ofx]) { expect(f.lines.map((l) => l.amount)).toEqual([-100.5, -70, 500]); expect(f.lines[1]!.installment).toEqual({ number: 2, total: 3 }); expect(invoiceSum(f.lines)).toBe(170.5); }
  });

  it("fatura paga antes do vencimento, com total zerado, é aceita como quitada", () => {
    const paid = (total: number, extra: Cell[][] = []) => parseInvoicePdf([row(["Total desta fatura", 20], ["Vencimento", 160]), row([`R$ ${total ? "90,00" : "0,00"}`, 20], ["05/01/2027", 160]), ...extra,
      row(["12/12", 20], ["PADARIA SOL", 80], ["90,00", 400]), row(["26/12", 20], ["PAGAMENTO EFETUADO", 80], ["- 90,00", 400])], TODAY);
    expect(settledInvoice(paid(0))).toEqual({ on: "2026-12-26" });
    expect(checkInvoice(paid(0))).toEqual({ status: "none" });
    expect(checkInvoice(paid(0, [row(["Total de lançamentos", 20], ["90,00", 200])]))).toEqual({ status: "ok" });
    expect(checkInvoice(paid(0, [row(["Total de lançamentos", 20], ["95,00", 200])]))).toEqual({ status: "mismatch", difference: 5 });
    expect(settledInvoice(paid(90))).toBeNull();
    expect(settledInvoice({ lines: [], totals: [], total: 0 })).toBeNull();
  });

  it("reconhece o cartão só pelo final, nunca pelo banco", () => {
    const f = { lines: [], totals: [], bank: "Itaú", last4: "1234" };
    expect(suggestedCardName(f)).toBe("Cartão Itaú final 1234");
    expect(cardOfInvoice(f, [{ name: "Cartão Itaú" }, { name: "Itaú 5678" }])).toBeUndefined();
    expect(cardOfInvoice(f, [{ name: "Cartão Itaú" }, { name: "Cartão Itaú final 1234" }])?.name).toBe("Cartão Itaú final 1234");
  });

  it("parcela só quando faz sentido", () => {
    expect(["LOJA 03/10", "Loja (3 de 10)", "LOJA 12/10", "LOJA 1/1", "UBER 22/12/2026"].map((d) => parseInstallment(d)?.number)).toEqual([3, 3, undefined, undefined, undefined]);
  });
});

const card = { id: "k", name: "Cartão Itaú", closing_day: 28, due_day: 5, credit_limit: 8000 };
const base = { incomes: [], recurring: [], commitments: [], debts: [], investments: [], transactions: [], settings: null, payments: [], cards: [card], cardPayments: [] } as any;
const ctx = (o: Record<string, any> = {}): InvoiceContext => ({
  card, month: "2026-12", due: "2027-01-05", stored: [],
  categories: [{ id: "mer", name: "Supermercado", kind: "expense" }, { id: "ves", name: "Vestuário", kind: "expense" }, { id: "cas", name: "Casa e manutenção", kind: "expense" }] as any, ...o, data: { ...base, ...o["data"] } });
const lines = parseInvoicePdf(PDF, TODAY).lines;

describe("separação da fatura", () => {
  it("pagamento fica de fora, parcelas à parte e o desconhecido vira pergunta", () => {
    const { rows } = classifyInvoice(lines, ctx());
    expect(rows.map((r) => r.group)).toEqual(["skip", "ask", "out", "ask", "ask", "parcel", "parcel"]);
    expect(rows[1]!.question).toMatchObject({ suggest: "Pets", text: "Você ainda não tem uma categoria para isso." });
    expect(rows.map((r) => r.position)).toEqual([1, 1, 1, 1, 2, 1, 1]);
    expect(rows[3]!.title).toBe("Studioab");
    expect(toPayload(rows[5]!, rows[5]!.choice!)).toMatchObject({ action: "installment", number: 3, total: 10, category_id: "cas", amount: -250 });
  });

  it("na fatura seguinte, a parcela já contada não entra de novo", () => {
    const next = lines.filter((l) => l.installment).map((l) => ({ ...l, installment: { ...l.installment!, number: l.installment!.number + 1 } }));
    const commitments = [{ id: "g", name: "Geladeira", kind: "installment", installment_amount: 250, installments_total: 8, first_installment: 3, first_due_date: "2027-01-05", credit_card_id: "k" }];
    const { rows } = classifyInvoice(next, ctx({ month: "2027-01", due: "2027-02-05", data: { commitments } }));
    expect(rows.map((r) => [r.group, r.choice!.do])).toEqual([["known", "existingInstallment"], ["parcel", "expense"]]);
  });

  it("a mesma fatura de novo não traz nada; a mesma compra em outro mês entra", () => {
    const { rows } = classifyInvoice(lines, ctx());
    const stored = rows.filter((r) => r.group !== "skip").map((r) => ({ credit_card_id: "k", account_id: null, invoice_month: "2026-12", date: r.line.date, amount: r.line.amount, position: r.position, merchant_key: r.merchantKey })) as any;
    expect(classifyInvoice(lines, ctx({ stored })).rows.map((r) => r.group)).toEqual(["skip"]);
    expect(classifyInvoice(lines, ctx({ stored, month: "2027-01" })).rows).toHaveLength(7);
  });

  it("compra lançada à mão, estorno e categoria aprendida no extrato", () => {
    const l = (description: string, amount: number, day = "10") => ({ date: `2026-12-${day}`, description, amount });
    const { rows } = classifyInvoice([l("SUPERM AVENIDA", -386.4), l("LOJA X", -50), l("ESTORNO LOJA X", 50, "12"), l("STUDIO AB", -75), l("CREDITO ANUIDADE", 9)], ctx({
      stored: [{ account_id: "itau", date: "2026-11-01", amount: -75, position: 1, merchant_key: merchantKey("PIX STUDIO AB"), transaction_id: "t0" }],
      data: { transactions: [{ id: "m", description: "Feira do mês", kind: "expense", amount: 386.4, date: "2026-12-09", credit_card_id: "k" }, { id: "t0", kind: "expense", amount: 75, date: "2026-11-01", category_id: "ves" }] } }));
    expect(rows.map((r) => r.group)).toEqual(["known", "skip", "skip", "out", "in"]);
    expect(rows[3]!.choice).toEqual({ do: "expense", category: "ves" });
  });
});

describe("assinatura e despesa fixa na fatura", () => {
  const netflix = [{ date: "2026-12-15", description: "NETFLIX.COM", amount: -49.9 }];
  it("assinatura do cartão não entra de novo e avisa se o valor mudou", () => {
    const commitments = [{ id: "s", name: "Netflix", kind: "recurring", installment_amount: 44.9, installments_total: null, first_due_date: "2026-06-05", credit_card_id: "k" }];
    const [r] = classifyInvoice(netflix, ctx({ data: { commitments } })).rows;
    expect(r).toMatchObject({ group: "known", choice: { do: "existingInstallment", id: "s" } });
    expect(r!.message).toContain("atualize em Parcelas");
  });
  it("despesa fixa sem cartão vira pergunta, para não contar duas vezes", () => {
    const [r] = classifyInvoice(netflix, ctx({ card: null, data: { recurring: [{ id: "b", name: "Netflix", kind: "expense", amount: 49.9, start_date: "2026-01-01", end_date: null }] } })).rows;
    expect(r!.group).toBe("ask");
    expect(toPayload(r!, r!.question!.options[0]!.choice)).toMatchObject({ action: "move_bill", ref: "b" });
  });
});

describe("fatura nos cálculos", () => {
  it("mês da fatura pelo vencimento, mesmo adiado pelo feriado", () => {
    expect([invoiceMonthOf("2027-01-05", 28, 5), invoiceMonthOf("2027-01-15", 5, 15), invoiceMonthOf("2027-02-01", 20, 30)]).toEqual(["2026-12", "2027-01", "2027-01"]);
  });
  it("total igual ao do banco, parcelas daqui para a frente e nenhuma fatura antiga em aberto", () => {
    const tx = (o: object) => ({ kind: "expense", credit_card_id: "k", invoice_month: "2026-12", ...o });
    const transactions = [tx({ id: "a", amount: 633.9, date: "2026-12-20" }), tx({ id: "b", amount: 30, date: "2026-12-29" }), tx({ id: "c", amount: 30, date: "2026-12-29", kind: "income" })] as any;
    const commitments = [{ id: "g", name: "Geladeira", kind: "installment", installment_amount: 250, installments_total: 8, first_installment: 3, first_due_date: "2027-01-05", credit_card_id: "k" }] as any;
    const inv = calculateCardInvoices([card], transactions, commitments);
    expect(inv[0]).toMatchObject({ month: "2026-12", total: 883.9 });
    expect([inv.length, inv.at(-1)!.month]).toEqual([8, "2027-07"]);
    const data = { ...base, transactions, commitments, cardPayments: [{ credit_card_id: "k", reference_month: "2026-12", paid_on: "2027-01-05" }] };
    expect(calculateFutureCommitments(data, monthIndexOf("2027-01-01"))[0]!.note).toBe("3/10");
    // Compra depois do fechamento calculado, mas que o banco colocou na fatura de dezembro: fica paga com ela.
    expect(calculateMonthlyBalance(data, monthIndexOf("2026-12-01")).items.filter((i) => i.group === "expense").every((i) => i.paid)).toBe(true);
  });
});
