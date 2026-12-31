import { describe, expect, it } from "vitest";
import { checkStatement, parseAmount, parseCsv, parseDate, parseOfx, parsePdfRows, type Cell } from "@/lib/statement/parse";
import { answered, classifyStatement, merchantKey, prettyTitle, summarizeReview, toPayload, type ClassifyContext } from "@/lib/statement/classify";
import { calculateAccountBalances, calculateMonthlyBalance, invoicePaymentsForBalance, monthIndexOf, statementMovements } from "@/lib/finance/engine";

const TODAY = "2026-12-30";
/** Uma linha de PDF: textos e a posição de cada um. */
const row = (...cells: [string, number][]): Cell[] => cells.map(([text, x]) => ({ text, x, right: x + text.length * 5 }));

describe("leitura do extrato", () => {
  it("lê valores e datas nos formatos dos bancos", () => {
    expect(["-1.900,00", "1.900,00-", "R$ 10,00", "10,00 D", "-R$ 7,50", "−3,20", "1234.56", "abc"].map(parseAmount)).toEqual([-1900, -1900, 10, -10, -7.5, -3.2, 1234.56, null]);
    expect(parseDate("05/12/2026", TODAY)).toBe("2026-12-05");
    expect(parseDate("31/12", TODAY)).toBe("2025-12-31");
    expect(parseDate("05 dez", TODAY)).toBe("2026-12-05");
    expect(parseDate("05/dez", TODAY)).toBe("2026-12-05");
    expect(parseDate("31/02/2026", TODAY)).toBeNull();
  });

  it("OFX sem fechamento de tags", () => {
    const s = parseOfx("<OFX><STMTTRN><TRNTYPE>DEBIT\n<DTPOSTED>20261212100000[-03:EST]\n<TRNAMT>-412.90\n<MEMO>RSCSS MERC &amp; CIA\n</STMTTRN><STMTTRN><DTPOSTED>20261205<TRNAMT>6500,00<MEMO>SALARIO</STMTTRN><LEDGERBAL><BALAMT>100.00<DTASOF>20261230</LEDGERBAL>");
    expect(s.lines).toEqual([{ date: "2026-12-12", amount: -412.9, description: "RSCSS MERC & CIA" }, { date: "2026-12-05", amount: 6500, description: "SALARIO" }]);
    expect(s.balances).toEqual([{ date: "2026-12-30", balance: 100 }]);
  });

  it("CSV sem cabeçalho e com cabeçalho", () => {
    expect(parseCsv("05/12/2026;SALDO ANTERIOR;10,00\n12/12/2026;PIX QRS PADARIA;-18,50", TODAY).lines).toEqual([{ date: "2026-12-12", description: "PIX QRS PADARIA", amount: -18.5 }]);
    const s = parseCsv('Data,Descrição,Crédito,Débito,Saldo\n12/12/2026,"MERCADO, LTDA",,"1.018,50","2.000,00"\n13/12/2026,PIX,"5,00",,"2.005,00"', TODAY);
    expect(s.lines.map((l) => [l.description, l.amount])).toEqual([["MERCADO, LTDA", -1018.5], ["PIX", 5]]);
  });

  it("PDF: data uma vez por dia, saldo do dia, totais e lançamentos futuros", () => {
    const s = parsePdfRows([
      row(["extrato conta corrente", 20]), row(["período 01/12/2026 a 30/12/2026", 20]),
      row(["data", 20], ["lançamentos", 90], ["valor (R$)", 400], ["saldo (R$)", 500]),
      row(["01/12", 20], ["SALDO ANTERIOR", 90], ["1.000,00", 500]),
      row(["05/12", 20], ["REMUNERACAO/SALARIO", 90], ["6.500,00", 400]),
      row(["SISPAG IMOBILIARIA", 90], ["-", 392], ["1.900,00", 400]),
      row(["SALDO DO DIA", 90], ["5.600,00", 500]),
      row(["22/12", 20], ["PIX TRANSF MARCOS L 22/12", 90], ["-180,00", 400]),
      row(["SALDO DO DIA", 90], ["5.420,00", 500]),
      row(["Total de saídas", 20], ["-2.080,00", 400]),
      row(["lançamentos futuros", 20]), row(["31/12/2026", 20], ["SEGURO", 90], ["-99,00", 400]),
    ], TODAY);
    expect(s.lines).toEqual([
      { date: "2026-12-05", amount: 6500, description: "REMUNERACAO/SALARIO" }, { date: "2026-12-05", amount: -1900, description: "SISPAG IMOBILIARIA" },
      { date: "2026-12-22", amount: -180, description: "PIX TRANSF MARCOS L 22/12" }]);
    expect(checkStatement(s)).toEqual({ status: "ok" });
    expect(checkStatement({ ...s, lines: s.lines.slice(0, 2) })).toMatchObject({ status: "mismatch", difference: -180 });
  });

  it("PDF: colunas separadas de entrada e saída, com saldo em cada linha, do mais novo para o mais antigo", () => {
    const s = parsePdfRows([
      row(["Data", 20], ["Histórico", 90], ["Entradas", 300], ["Saídas", 400], ["Saldo", 500]),
      row(["12/12/2026", 20], ["MERCADO", 90], ["412,90", 400], ["587,10", 500]),
      row(["11/12/2026", 20], ["PIX RECEBIDO", 90], ["1.000,00", 300], ["1.000,00", 500]),
    ], TODAY);
    expect(s.lines.map((l) => l.amount)).toEqual([-412.9, 1000]);
    const t = parsePdfRows([
      row(["12/12/2026", 20], ["MERCADO", 90], ["-412,90", 400], ["587,10", 500]),
      row(["11/12/2026", 20], ["PIX RECEBIDO", 90], ["1.000,00", 400], ["1.000,00", 500]),
    ], TODAY);
    expect(t.lines.map((l) => l.amount)).toEqual([-412.9, 1000]);
    expect(checkStatement(t)).toEqual({ status: "ok" });
  });

  it("saldo do dia em linha própria: o negativo sem sinal e o de abertura são reconhecidos", () => {
    const pdf = (buy: string) => parsePdfRows([
      row(["Data", 20], ["Lançamentos", 90], ["Valor (R$)", 400], ["Saldo (R$)", 500]),
      row(["12/12/2026", 20], ["120,00", 500]),
      row(["12/12/2026", 20], ["PIX RECEBIDO", 90], ["200,00", 400]),
      row(["11/12/2026", 20], ["80,00", 500]),
      row(["11/12/2026", 20], ["MERCADO", 90], [buy, 400]),
      row(["10/12/2026", 20], ["PADARIA", 90], ["-10,00", 400]),
      row(["10/12/2026", 20], ["20,00", 500]),
    ], TODAY);
    const t = pdf("-90,00");
    expect(t.opening).toBe(20);
    expect(t.balances).toEqual([{ date: "2026-12-11", balance: -80 }, { date: "2026-12-12", balance: 120 }]);
    expect(checkStatement(t)).toEqual({ status: "ok" });
    expect(checkStatement(pdf("-91,00")).status).toBe("mismatch");
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
const ctx = (o: Record<string, any> = {}): ClassifyContext => ({
  account: { id: "itau", name: "Itaú", archived: false } as any,
  accounts: [{ id: "itau", name: "Itaú" }, { id: "poup", name: "Poupança" }] as any,
  categories: [{ id: "mer", name: "Supermercado", kind: "expense" }, { id: "laz", name: "Lazer", kind: "expense" }] as any,
  transfers: [], invoices: [], stored: [],
  ...o,
  data: {
    incomes: [{ id: "sal", name: "Salário", amount: 6500, in_budget: true, active: true, frequency: "monthly", start_date: "2026-12-01", end_date: null, pay_day: 5 }],
    recurring: [
      { id: "alu", name: "Aluguel", amount: 1900, kind: "expense", day_of_month: 5, start_date: "2026-01-01", end_date: null },
      { id: "luz", name: "Energia", amount: 210, kind: "expense", day_of_month: 15, start_date: "2026-01-01", end_date: null }],
    commitments: [], debts: [], investments: [], transactions: [], settings: null, payments: [],
    cards: [{ id: "k", name: "Visa", closing_day: 5, due_day: 15 }], cardPayments: [], ...(o["data"] ?? {}),
  } as any,
});
const l = (date: string, description: string, amount: number) => ({ date: `2026-${date}`, description, amount });
const run = (lines: ReturnType<typeof l>[], o = {}) => classifyStatement(lines, ctx(o));

describe("separação do extrato", () => {
  it("reconhece salário, contas fixas e fatura sem criar gasto", () => {
    const { rows } = run([l("12-05", "REMUNERACAO/SALARIO", 6500), l("12-05", "SISPAG IMOBILIARIA", -1900), l("12-15", "DA ENEL 99812", -214.37), l("12-15", "PAG CARTAO CREDITO", -900)]);
    expect(rows.map((r) => r.group)).toEqual(["known", "known", "known", "known"]);
    expect(rows.map((r) => r.choice)).toEqual([
      { do: "linked", income: "sal" }, { do: "payment", type: "recurring", id: "alu", month: "2026-12" },
      { do: "payment", type: "recurring", id: "luz", month: "2026-12" }, { do: "invoice", card: "k", month: "2026-12" }]);
    expect(summarizeReview(rows)).toMatchObject({ expenses: 0, incomes: 0, known: 4 });
  });

  it("conta paga no começo do mês seguinte quita o mês do vencimento", () => {
    const { rows } = run([l("11-05", "ALUGUEL", -1900), l("12-02", "ALUGUEL", -1900)]);
    expect(rows.map((r) => (r.choice as any).month)).toEqual(["2026-11", "2026-12"]);
  });

  it("valor muito diferente do cadastro não é tratado como a conta fixa", () => {
    expect(run([l("12-15", "ENEL", -900)]).rows[0]).toMatchObject({ group: "ask", question: { suggest: "Contas da casa" } });
  });

  it("salário em duas partes pergunta em vez de somar de novo", () => {
    const { rows } = run([l("12-20", "ADIANTAMENTO SALARIO", 2600)]);
    expect(rows[0]).toMatchObject({ group: "ask", choice: null });
    expect(rows[0]!.question!.options[0]!.choice).toEqual({ do: "linked", income: "sal" });
  });

  it("extrato da Wise em CSV: só reais, com o saldo de cada linha conferido", () => {
    const csv = (tail: string) => parseCsv(`"TransferWise ID",Date,Amount,Currency,Description,"Payment Reference","Running Balance"
T3,12-12-2026,-108.00,BRL,"Sent money to SANEAMENTO CIDADE with reference 123",,392.00
T2,11-12-2026,-500.00,BRL,"Sent money to Carla Mendes Rocha",,500.00
${tail}`, TODAY);
    const t = csv("T1,11-12-2026,1000.00,BRL,\"Received money from ACME LTDA\",,1000.00\nU1,10-12-2026,50.00,USD,\"Received money from ACME INC\",,50.00");
    expect(t).toMatchObject({ opening: 0, foreign: ["USD"], balances: [{ date: "2026-12-11", balance: 500 }, { date: "2026-12-12", balance: 392 }] });
    expect(t.lines.map((x) => x.amount)).toEqual([-108, -500, 1000]);
    expect(checkStatement(t)).toEqual({ status: "ok" });
    expect(prettyTitle(t.lines[0]!.description)).toBe("Saneamento Cidade");
    const { rows } = run(t.lines as any, { family: ["Carla Mendes"], data: { recurring: [{ id: "agua", name: "Água", amount: 100, kind: "expense", day_of_month: 8, start_date: "2026-01-01", end_date: null }] } });
    expect(rows[0]).toMatchObject({ group: "known", choice: { do: "payment", id: "agua" } });
    expect(rows[1]).toMatchObject({ group: "ask", choice: null });
    expect(rows[1]!.question!.options.map((o) => o.choice)).toEqual([{ do: "account", id: "poup" }, { do: "linked", income: null }, { do: "expense", category: null }]);
  });

  it("Mercado Pago: junta a descrição quebrada em volta do valor, mesmo na troca de página", () => {
    const at = (y: number, ...cells: [string, number][]) => row(...cells).map((c) => ({ ...c, y }));
    const move = (y: number, date: string, id: string, value: string, balance: string, text?: string) =>
      at(y, [date, 30], ...(text ? [[text, 89] as [string, number]] : []), [id, 197], [value, 300], [balance, 370]);
    const head = (y: number) => at(y, ["Data", 40], ["Descrição", 89], ["ID da operação", 197], ["Valor", 312], ["Saldo", 384]);
    const t = parsePdfRows([
      head(440), at(416, ["Pix recebido EMPRESA", 89]), move(410, "01-12-2026", "191000000001", "R$ 1.500,00", "R$ 1.500,00"), at(405, ["ACME LTDA", 89]),
      at(380, ["Pix enviado Rui", 89]), move(373, "02-12-2026", "191000000002", "R$ -100,00", "R$ 1.400,00"), at(368, ["Mendes", 89]),
      at(98, ["Pagamento com Pix", 89]), at(13, ["1/2", 398]),
      head(584), move(560, "03-12-2026", "191000000003", "R$ -8,00", "R$ 1.392,00", "MERCEARIA E"), at(546, ["DISTRIBUIDORA SOL", 89]),
      move(507, "04-12-2026", "191000000004", "R$ 0,09", "R$ 1.392,09", "Rendimentos"),
    ], TODAY);
    expect(t.lines.map((x) => [x.description, x.amount])).toEqual([["Pix recebido EMPRESA ACME LTDA", 1500], ["Pix enviado Rui Mendes", -100],
      ["Pagamento com Pix MERCEARIA E DISTRIBUIDORA SOL", -8], ["Rendimentos", 0.09]]);
    expect(checkStatement(t)).toEqual({ status: "ok" });
    expect(prettyTitle(t.lines[2]!.description)).toBe("Mercearia e Distribuidora Sol");
  });

  it("transferência entre contas já importadas, salário parecido e conversão de moeda", () => {
    const { rows } = run([l("12-19", "Enviou dinheiro para CARLA MENDES ROCHA", -600), l("12-19", "Enviou dinheiro para CARLA MENDES ROCHA", -650), l("12-04", "PIX RECEBIDO ACME LTDA", 6000), l("12-09", "450,00 USD convertidos para 2.560,04 BRL", 2560.04)], {
      family: ["Carla"], stored: [{ id: "s1", account_id: "poup", date: "2026-12-19", amount: 600, position: 1, merchant_key: "CARLA", action: "linked", income_id: null }] });
    expect(rows[0]).toMatchObject({ group: "known", title: "Transferência para Poupança", choice: { do: "linked", income: null } });
    expect(rows[1]).toMatchObject({ group: "ask", choice: null });
    expect(rows[2]!.question!.options[0]).toEqual({ label: "Sim, Salário", choice: { do: "linked", income: "sal" } });
    expect(rows[3]).toMatchObject({ group: "ask", title: "Conversão de USD" });
  });

  it("fatura de um cartão que não está cadastrado não quita a de outro", () => {
    const cards = [{ id: "k", name: "Cartão Itaú Visa", closing_day: 5, due_day: 15 }];
    const paid = [{ id: "p", credit_card_id: "k", reference_month: "2026-12", paid_on: "2026-12-08", account_id: null, paid_amount: null }];
    const pay = l("12-13", "Pagamento de fatura Cartão de crédito", -349.25);
    const row0 = run([pay], { data: { cards, cardPayments: paid } }).rows[0]!;
    expect(row0).toMatchObject({ group: "ask", choice: null });
    expect(row0.question!.options.at(-1)!.choice).toMatchObject({ do: "expense" });
    expect(run([pay], { data: { cards } }).rows[0]).toMatchObject({ group: "known", choice: { do: "invoice", card: "k" } });
  });

  it("Pix do próprio titular pergunta de onde veio e não soma sozinho", () => {
    const { rows } = run([l("12-10", "PIX RECEBIDO CARLA MENDES ROCHA", 500), l("12-11", "PIX RECEBIDO CARLA SOUZA", 50)], { family: ["Carla Mendes"] });
    expect(rows.map((r) => [r.group, r.choice])).toEqual([["ask", null], ["in", { do: "income" }]]);
    expect(rows[0]!.question!.options.map((o) => o.choice)).toEqual([{ do: "account", id: "poup" }, { do: "linked", income: null }, { do: "income" }]);
  });

  it("pergunta quando é Pix para pessoa, mas não quando é estabelecimento", () => {
    const { rows } = run([l("12-22", "PIX TRANSF MARCOS L 22/12", -180), l("12-12", "RSCSS MERC BAIRRO", -412.9), l("12-14", "PIX TRANSF CARLA M", 120)]);
    expect(rows.map((r) => r.group)).toEqual(["ask", "out", "in"]);
    expect(rows[0]!.question!.options.map((o) => o.label)).toContain("Foi para Poupança");
    expect(rows[1]!.choice).toEqual({ do: "expense", category: "mer" });
  });

  it("não repete o que já foi importado, mas aceita um segundo gasto igual no mesmo dia", () => {
    const stored = [{ account_id: "itau", date: "2026-12-12", amount: "-10.00", position: 1, merchant_key: "X" }];
    const { rows, duplicates } = run([l("12-12", "ONIBUS", -10), l("12-12", "ONIBUS", -10)], { stored });
    expect(duplicates).toHaveLength(1);
    expect(rows.map((r) => r.position)).toEqual([2]);
    expect(run([l("12-12", "ONIBUS", -10)], { stored: [{ ...stored[0], account_id: "poup" }] }).duplicates).toHaveLength(0);
  });

  it("reconhece o lançamento e a transferência já registrados à mão, uma vez cada", () => {
    const { rows } = run([l("12-13", "RSCSS MERC BAIRRO", -50), l("12-13", "RSCSS MERC BAIRRO", -50), l("12-10", "TED 0403 A SOUZA", -1500)], {
      transfers: [{ id: "tr", from_account_id: "itau", to_account_id: "poup", amount: 1500, date: "2026-12-10" }],
      data: { transactions: [{ id: "m", description: "Feira", amount: 50, kind: "expense", date: "2026-12-12", account_id: "itau", credit_card_id: null, paid: true }] },
    });
    expect(rows.map((r) => r.choice!.do)).toEqual(["existing", "expense", "existingTransfer"]);
  });

  it("lembra a categoria escolhida antes para o mesmo lugar", () => {
    const { rows } = run([l("12-22", "PIX TRANSF MARCOS L 22/12", -180)], {
      stored: [{ account_id: "itau", date: "2026-11-22", amount: -90, position: 1, merchant_key: merchantKey("PIX TRANSF MARCOS L 22/11"), transaction_id: "t0" }],
      data: { transactions: [{ id: "t0", description: "x", amount: 90, kind: "expense", date: "2026-11-22", category_id: "laz", account_id: "itau" }] },
    });
    expect(rows[0]).toMatchObject({ group: "out", choice: { do: "expense", category: "laz" } });
  });

  it("aplicação automática fica de fora", () => {
    expect(run([l("12-12", "APLIC AUT MAIS", -300)]).rows[0]!.group).toBe("skip");
  });

  it("limpa o nome e monta o que vai para o banco", () => {
    expect(prettyTitle("RSCSS MERC BAIRRO 12/12")).toBe("Merc Bairro");
    expect(prettyTitle("PIX TRANSF CARLA M")).toBe("Pix Carla M");
    const r = run([l("12-15", "ENEL", -214.37)]).rows[0]!;
    expect(toPayload(r, r.choice!)).toMatchObject({ action: "payment", source_type: "recurring", ref: "luz", month_key: "2026-12", amount: -214.37 });
  });
});

describe("gasto sem categoria", () => {
  it("sempre pergunta, e nunca usa Outros", () => {
    const categories = [{ id: "out", name: "Outros", kind: "expense" }, { id: "mer", name: "Supermercado", kind: "expense" }];
    const { rows } = run([l("12-26", "CONTABIL SILVA ME", -350), l("12-27", "TAR PACOTE MENSAL", -30), l("12-28", "PET CENTER 044", -96.5), l("12-28", "MERCADOLIVRE*LOJA", -20)], { categories,
      stored: [{ account_id: "itau", date: "2026-11-26", amount: -350, position: 1, merchant_key: merchantKey("CONTABIL SILVA ME"), transaction_id: "t0" }],
      data: { transactions: [{ id: "t0", description: "x", amount: 350, kind: "expense", date: "2026-11-26", category_id: "out", account_id: "itau" }] } });
    expect(rows.map((r) => [r.group, r.question?.suggest])).toEqual([["ask", undefined], ["ask", "Impostos e tarifas"], ["ask", "Pets"], ["ask", undefined]]);
    expect(rows.every((r) => !answered(r.fallback))).toBe(true);
  });
});

describe("efeito nos cálculos", () => {
  it("valor real só no mês pago", () => {
    const data = { ...ctx().data, payments: [{ source_type: "recurring", source_id: "luz", month_key: "2026-12", paid_at: "2026-12-15T15:00:00Z", amount: 214.37 }] } as any;
    const luz = (mi: number) => calculateMonthlyBalance(data, mi).items.find((i) => i.refId === "luz")!.amount;
    expect([luz(monthIndexOf("2026-12-01")), luz(monthIndexOf("2027-01-01"))]).toEqual([214.37, 210]);
  });
  it("salário, conta fixa e fatura do extrato mudam o saldo; o que é anterior ao saldo informado não", () => {
    const moves = [
      ...statementMovements([
        { action: "linked", account_id: "a", date: "2026-12-05", amount: 6500 }, { action: "payment", account_id: "a", date: "2026-12-06", amount: -1900 },
        { action: "payment", account_id: "a", date: "2026-11-06", amount: -1900 }, { action: "transaction", account_id: "a", date: "2026-12-07", amount: -50 }]),
      ...invoicePaymentsForBalance([], [{ credit_card_id: "k", reference_month: "2026-12", paid_on: "2026-12-15", account_id: "a", paid_amount: 900 }]),
    ];
    expect(calculateAccountBalances([{ id: "a", opening_balance: 100, opening_date: "2026-12-01" }], [], TODAY, moves).get("a")).toBe(3800);
  });
});
