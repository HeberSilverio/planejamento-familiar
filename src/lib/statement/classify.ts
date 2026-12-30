/**
 * Decide o que cada linha do extrato é, sem contar em dobro o que a família já cadastrou.
 * Funções puras: a tela mostra a sugestão e a pessoa confirma.
 */
import { calculateMonthlyBalance, daysBetween, dueDateIn, incomeAmountInMonth, invoiceDueDate, monthIndexOf, monthKey, type CardInvoice } from "@/lib/finance/engine";
import type { Account, Category, FinanceData, MonthItem, StoredLine } from "@/lib/finance/types";
import { money } from "@/lib/format";
import { normalize, type StatementLine } from "./parse";

/** O que a linha vai virar. */
export type Choice =
  | { do: "expense"; category: string | null }
  | { do: "income" }
  | { do: "account"; id: string }
  | { do: "payment"; type: "recurring" | "commitment" | "debt"; id: string; month: string }
  | { do: "invoice"; card: string; month: string }
  | { do: "linked"; income: string | null }
  | { do: "existing"; id: string }
  | { do: "existingTransfer"; id: string };

export type Group = "ask" | "known" | "out" | "in" | "skip";

export interface ReviewRow {
  key: string;
  line: StatementLine;
  /** Posição entre linhas iguais (mesmo dia e valor). */
  position: number;
  title: string;
  merchantKey: string;
  group: Group;
  /** Nulo quando a pessoa precisa responder. */
  choice: Choice | null;
  /** O que a linha vira se a pessoa disser "Não é isso". */
  fallback: Choice;
  message?: string | undefined;
  question?: { text: string; options: { label: string; choice: Choice }[] } | undefined;
}

export interface ClassifyContext {
  account: Account;
  accounts: Account[];
  categories: Category[];
  data: FinanceData;
  transfers: { id: string; from_account_id: string | null; to_account_id: string | null; amount: number | string; date: string }[];
  invoices: CardInvoice[];
  stored: StoredLine[];
}

const n = (v: unknown) => Number(v ?? 0) || 0;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Prefixos que o banco põe antes do nome de quem recebeu. */
const PREFIX = /^(RSCSS|RSCCS|RSHOP|REDSHOP|PIX QRS|PIX QR CODE|PIX TRANSF(ERENCIA)?|PIX ENVIADO|PIX RECEBIDO|PIX|COMPRA (NO )?(CARTAO|DEBITO)|COMPRA|DEB(ITO)? AUT(OMATICO)?|SISPAG|DA|TED|DOC|TRANSF(ERENCIA)?|PAG(TO|AMENTO)?( DE)?( BOLETO| TITULO| CONTA)?|BOLETO|INT|TBI)\b[\s.\-:]*/;

export function merchantKey(description: string): string {
  let s = normalize(description).replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, " ");
  for (let i = 0; i < 2; i++) s = s.replace(PREFIX, "");
  s = s.replace(/[^A-Z ]+/g, " ").replace(/\s+/g, " ").trim();
  return s || normalize(description);
}

const LOWER = new Set(["DE", "DA", "DO", "DOS", "DAS", "E"]);
export function prettyTitle(description: string): string {
  const d = normalize(description);
  const name = merchantKey(description).split(" ").map((w, i) => (i && LOWER.has(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(" ");
  if (/^PIX (TRANSF|ENVIADO|RECEBIDO)/.test(d)) return `Pix ${name}`;
  return name;
}

const HINTS: [RegExp, string][] = [
  [/\b(SUPERM|MERC(ADO)?\b|MERCEARIA|HORTI|ATACAD|ASSAI|CARREFOUR|SACOLAO|PADARIA|ACOUGUE|FEIRA|PAO DE ACUCAR|HIPER)/, "Supermercado"],
  [/\b(POSTO|COMBUST|UBER|99 ?(APP|POP|TAXI|\*)|ESTACION|PEDAGIO|SEM PARAR|METRO|SHELL|IPIRANGA|OFICINA|AUTO ?PECAS|TAXI)/, "Transporte"],
  [/\b(DROG|FARMAC|HOSPITAL|CLINICA|LABORAT|DENTIST|ODONTO|MEDIC|UNIMED|AMIL)/, "Saúde"],
  [/\b(PIZZA|RESTAUR|LANCH|IFOOD|BURG|CAFE|CHURRASC|SUSHI|\bBAR\b|SORVET|RAPPI|MC ?DONALD)/, "Restaurantes"],
  [/\b(NETFLIX|SPOTIFY|DISNEY|HBO|PRIME|YOUTUBE|GLOBOPLAY|APPLE|GOOGLE|ICLOUD|ASSINATURA)/, "Assinaturas"],
  [/\b(ENEL|CEMIG|CPFL|LIGHT|COPEL|ENERGIA|ELETRO|EQUATORIAL|NEOENERGIA|SABESP|SANEP|COPASA|CEDAE|AGUA|COMGAS|GAS\b|VIVO|CLARO|TIM\b|OI\b|INTERNET|TELEF)/, "Contas da casa"],
  [/\b(ESCOLA|COLEGIO|FACULD|UNIVERS|CURSO|LIVRARIA|PAPELARIA)/, "Educação"],
  [/\b(CINE|TEATRO|INGRESSO|SHOW|HOTEL|PARQUE|VIAGE|AIRBNB|LATAM|GOL\b|AZUL\b)/, "Lazer"],
  [/\b(ALUGUEL|IMOBILI|CONDOMIN|IPTU)/, "Moradia"],
  [/\b(TAR(IFA)?\b|IOF|JUROS|ANUIDADE|PACOTE)/, "Outros"],
];

/** Nomes que aparecem no extrato no lugar do nome que a família deu à conta. */
const SYNONYMS: [RegExp, RegExp][] = [
  [/ENERGIA|LUZ/, /ENEL|CEMIG|CPFL|\bLIGHT|COPEL|ENERG|ELETRO|EQUATORIAL|CELESC|COELBA/],
  [/AGUA|ESGOTO/, /SABESP|COPASA|CEDAE|SANE|AGUA|EMBASA|COMPESA|CAESB/],
  [/\bGAS\b/, /COMGAS|NATURGY|ULTRAGAZ|\bGAS\b/],
  [/INTERNET|CELULAR|TELEFONE|WIFI/, /VIVO|CLARO|\bTIM\b|\bOI\b|\bNET\b|TELEF|INTERNET|FIBRA/],
  [/ALUGUEL/, /ALUGUEL|IMOBIL|LOCACAO/],
  [/CONDOMINIO/, /CONDOM/],
  [/FINANCIAMENTO|CASA/, /FINANC|HABITAC|CREDITO IMOB/],
  [/ESCOLA|COLEGIO|FACULDADE/, /ESCOLA|COLEGIO|FACULD|EDUCA|MENSALIDADE/],
  [/PLANO DE SAUDE|SAUDE/, /UNIMED|AMIL|SAUDE|HAPVIDA|NOTRE/],
  [/SEGURO/, /SEGUR|PORTO/],
  [/STREAMING/, /NETFLIX|SPOTIFY|DISNEY|HBO|GLOBOPLAY|PRIME/],
];

const SALARY = /SALAR|REMUNERA|PROVENTO|FOLHA|PRO.?LABORE|ADIANT/;
const CARD_BILL = /\bFATURA\b|ITAUCARD|\b(PAG\w*|PGTO|PGT|FAT)\b.*\bCART|\bCARTAO (DE )?CREDITO/;
const SWEEP = /\b(APLIC|RES|RESG|RESGATE|APL)\b.*\bAUT\b|\bAUT MAIS\b/;

function nameMatches(label: string, description: string): boolean {
  const name = normalize(label);
  const d = normalize(description);
  if (name.split(/[^A-Z]+/).some((w) => w.length >= 4 && d.includes(w))) return true;
  return SYNONYMS.some(([mine, theirs]) => mine.test(name) && theirs.test(d));
}

export function classifyStatement(lines: StatementLine[], ctx: ClassifyContext): { rows: ReviewRow[]; duplicates: StatementLine[] } {
  const { account, categories, data, stored } = ctx;
  const cats = categories.filter((c) => c.kind === "expense");
  const others = ctx.accounts.filter((a) => a.id !== account.id && !a.archived);
  const slot = (l: { date: string; amount: number | string }) => `${l.date}|${n(l.amount).toFixed(2)}`;

  // Repetidas: mesmo dia e valor. Vale entre formatos, que descrevem a mesma compra de jeitos diferentes.
  const taken = new Map<string, Set<number>>();
  for (const s of stored) if (s.account_id === account.id) taken.set(slot(s), (taken.get(slot(s)) ?? new Set()).add(s.position));
  const before = new Map([...taken].map(([k, v]) => [k, v.size]));
  const seen = new Map<string, number>();

  // Categoria usada da última vez para o mesmo estabelecimento.
  const learned = new Map<string, string | null>();
  for (const s of [...stored].sort((a, b) => a.date.localeCompare(b.date))) {
    const t = s.transaction_id && data.transactions.find((x) => x.id === s.transaction_id);
    if (t && t.kind === "expense" && t.category_id) learned.set(s.merchant_key, t.category_id);
  }

  const used = new Set(stored.flatMap((s) => [
    s.transaction_id && `t:${s.transaction_id}`,
    s.transfer_id && s.account_id === account.id && `r:${s.transfer_id}`,
    s.obligation_payment_id && `o:${s.obligation_payment_id}`,
    s.card_invoice_id && `c:${s.card_invoice_id}`,
    s.income_id && `i:${s.income_id}:${s.date.slice(0, 7)}`,
  ].filter((x): x is string => !!x)));
  const claim = (k: string) => { used.add(k); return true; };

  const guess = (description: string, key: string): string | null => {
    if (learned.has(key)) return learned.get(key)!;
    const d = normalize(description);
    const hint = HINTS.find(([re]) => re.test(d))?.[1];
    return (hint && cats.find((c) => normalize(c.name) === normalize(hint))?.id) || cats.find((c) => d.includes(normalize(c.name)))?.id || null;
  };

  const bills = new Map<number, MonthItem[]>();
  const billsOf = (mi: number) => {
    if (!bills.has(mi)) bills.set(mi, calculateMonthlyBalance(data, mi, [], mi).items.filter((i) => i.refId && i.dueDate && (i.payType === "recurring" || i.payType === "commitment" || i.payType === "debt")));
    return bills.get(mi)!;
  };
  const registered = (i: MonthItem) =>
    n(i.payType === "recurring" ? data.recurring.find((r) => r.id === i.refId)?.amount : i.payType === "commitment" ? data.commitments.find((c) => c.id === i.refId)?.installment_amount : data.debts.find((d) => d.id === i.refId)?.installment_amount);

  const duplicates: StatementLine[] = [];
  const rows: ReviewRow[] = [];

  lines.forEach((line, index) => {
    const k = slot(line);
    const nth = (seen.get(k) ?? 0) + 1;
    seen.set(k, nth);
    if (nth <= (before.get(k) ?? 0)) { duplicates.push(line); return; }
    const positions = taken.get(k) ?? new Set<number>();
    let position = 1;
    while (positions.has(position)) position++;
    taken.set(k, positions.add(position));

    const d = normalize(line.description);
    const key = merchantKey(line.description);
    const value = Math.abs(line.amount);
    const mi = monthIndexOf(line.date);
    const debit = line.amount < 0;
    const category = debit ? guess(line.description, key) : null;
    const fallback: Choice = debit ? { do: "expense", category } : { do: "income" };
    const row: ReviewRow = { key: `${index}`, line, position, title: prettyTitle(line.description), merchantKey: key, group: debit ? "out" : "in", choice: fallback, fallback };
    const known = (choice: Choice, title: string, message: string) => rows.push({ ...row, group: "known", choice, title, message });

    // Aplicação automática: o dinheiro sai e volta sozinho, não é gasto nem renda.
    if (SWEEP.test(d) && !/REND/.test(d)) { rows.push({ ...row, group: "skip", message: "Aplicação automática da própria conta." }); return; }

    // Já lançado à mão.
    const manual = data.transactions.find((t) => !used.has(`t:${t.id}`) && !t.credit_card_id && t.kind === (debit ? "expense" : "income") && same(n(t.amount), value)
      && (t.account_id === account.id || !t.account_id) && Math.abs(daysBetween(t.date, line.date)) <= 3);
    if (manual && claim(`t:${manual.id}`)) return void known({ do: "existing", id: manual.id }, manual.description, `Você já tinha lançado em ${br(manual.date)}. Não entra de novo.`);

    const moved = ctx.transfers.find((t) => !used.has(`r:${t.id}`) && (debit ? t.from_account_id : t.to_account_id) === account.id && same(n(t.amount), value) && Math.abs(daysBetween(t.date, line.date)) <= 3);
    if (moved && claim(`r:${moved.id}`)) {
      const other = ctx.accounts.find((a) => a.id === (debit ? moved.to_account_id : moved.from_account_id))?.name ?? "outra conta";
      return void known({ do: "existingTransfer", id: moved.id }, `Transferência ${debit ? "para" : "de"} ${other}`, "Essa transferência já está no Discovery. Não entra de novo.");
    }

    if (!debit) {
      const sources = [
        ...data.incomes.filter((i) => i.in_budget && incomeAmountInMonth(i, mi) > 0).map((i) => ({ id: i.id, name: i.name, amount: n(i.amount), day: i.pay_day, once: (i.frequency ?? "monthly") === "monthly" || i.frequency === "annual" })),
        ...data.recurring.filter((r) => r.kind === "income" && billActive(r, mi)).map((r) => ({ id: r.id, name: r.name, amount: n(r.amount), day: r.day_of_month, once: true })),
      ];
      const hit = sources.filter((s) => !s.once || !used.has(`i:${s.id}:${line.date.slice(0, 7)}`)).find((s) => {
        const near = !s.day || Math.abs(daysBetween(dueDateIn(mi, s.day), line.date)) <= 7;
        const words = SALARY.test(d) || nameMatches(s.name, line.description);
        return (same(s.amount, value) && (near || words)) || (words && Math.abs(value - s.amount) <= s.amount * 0.3);
      });
      if (hit) {
        claim(`i:${hit.id}:${line.date.slice(0, 7)}`);
        return void known({ do: "linked", income: hit.id }, hit.name, `É a renda “${hit.name}” que você cadastrou. Não soma de novo.${same(hit.amount, value) ? "" : ` O mês continua contando ${money(hit.amount)}, o valor do cadastro.`}`);
      }
      if (SALARY.test(d) && sources.length) {
        rows.push({ ...row, group: "ask", choice: null, question: { text: "Faz parte de uma renda que você já cadastrou?", options: [
          ...sources.map((s) => ({ label: `Sim, ${s.name}`, choice: { do: "linked", income: s.id } as Choice })),
          { label: "Não, é dinheiro a mais", choice: { do: "income" } },
        ] } });
        return;
      }
      rows.push(row);
      return;
    }

    // Fatura do cartão.
    const cards = (data.cards ?? []).filter((c) => c.closing_day && c.due_day).flatMap((c) => [-2, -1, 0, 1].map((delta) => {
      const month = monthKey(mi + delta);
      const due = invoiceDueDate(month, c.closing_day!, c.due_day!);
      return { card: c, month, late: Math.abs(daysBetween(due, line.date)), total: ctx.invoices.find((i) => i.creditCardId === c.id && i.month === month)?.total };
    })).filter((c) => c.late <= 15 && !used.has(`v:${c.card.id}:${c.month}`) && !linkedInvoice(c.card.id, c.month)).sort((a, b) => a.late - b.late);
    const exact = cards.find((c) => c.total != null && same(c.total, value));
    if (CARD_BILL.test(d) || exact) {
      const invoiceNote = (c: (typeof cards)[number]) => `Quita a fatura do ${c.card.name}. ${c.total != null && same(c.total, value) ? "As compras dela não entram de novo."
        : c.total != null ? `Você lançou ${money(c.total)} em compras nela; a diferença não aparece como gasto.` : "Não há compras lançadas nela, então esse valor não aparece como gasto."}`;
      const perCard = cards.filter((c, i) => cards.findIndex((x) => x.card.id === c.card.id) === i);
      const pick = exact ?? (perCard.length === 1 ? perCard[0] : perCard.find((c) => nameMatches(c.card.name, line.description)));
      if (pick) {
        claim(`v:${pick.card.id}:${pick.month}`);
        return void known({ do: "invoice", card: pick.card.id, month: pick.month }, "Fatura do cartão", invoiceNote(pick));
      }
      if (perCard.length) {
        rows.push({ ...row, title: "Fatura do cartão", group: "ask", choice: null, question: { text: "De qual cartão é esta fatura?", options: [
          ...perCard.map((c) => ({ label: c.card.name, choice: { do: "invoice", card: c.card.id, month: c.month } as Choice })),
          { label: "Não é fatura, é um gasto", choice: fallback },
        ] } });
        return;
      }
      return void known({ do: "linked", income: null }, "Fatura do cartão", "Sem um cartão com fechamento e vencimento cadastrados, ela só desconta do saldo e não aparece como gasto.");
    }

    // Despesa fixa, parcela ou dívida cadastrada.
    const bill = [mi - 1, mi, mi + 1].flatMap(billsOf).filter((i) => !used.has(`b:${i.payType}:${i.refId}:${i.monthKey}`) && !linkedPayment(i)).map((i) => {
      const amount = registered(i);
      const days = Math.abs(daysBetween(i.dueDate!, line.date));
      const named = nameMatches(i.label, line.description);
      const fits = same(amount, value) ? days <= (named ? 15 : 5) : named && days <= 12 && Math.abs(amount - value) <= amount * 0.4;
      return { i, amount, days, fits, score: (named ? 0 : 20) + (same(amount, value) ? 0 : 10) + days };
    }).filter((b) => b.fits).sort((a, b) => a.score - b.score)[0];
    if (bill) {
      const { i, amount } = bill;
      claim(`b:${i.payType}:${i.refId}:${i.monthKey}`);
      const kind = i.payType === "recurring" ? "a despesa fixa" : i.payType === "debt" ? "a dívida" : "o compromisso";
      return void known({ do: "payment", type: i.payType as "recurring" | "commitment" | "debt", id: i.refId!, month: i.monthKey! }, i.label,
        same(amount, value) ? `É ${kind} “${i.label}”. Fica paga em ${br(line.date)}.`.replace(/(o compromisso .*)paga/, "$1pago")
          : `É ${kind} “${i.label}”, com ${money(amount)} no cadastro. Só este mês passa a usar ${money(value)}.`);
    }

    // Dinheiro para uma pessoa ou outra conta: o texto do banco não diz o que foi.
    const toAccount = others.map((a) => ({ label: `Foi para ${a.name}`, choice: { do: "account", id: a.id } as Choice }));
    if (!learned.has(key) && !category && /^(TED|DOC|TRANSF|TBI|PIX TRANSF|PIX ENVIADO)/.test(d)) {
      rows.push({ ...row, group: "ask", choice: null, question: { text: "O que foi isso?", options: [
        ...cats.map((c) => ({ label: c.name, choice: { do: "expense", category: c.id } as Choice })),
        ...(cats.length ? [] : [{ label: "Um gasto", choice: { do: "expense", category: null } as Choice }]),
        ...toAccount,
      ] } });
      return;
    }
    rows.push(row);
  });

  function linkedInvoice(card: string, month: string) {
    const paid = (data.cardPayments ?? []).find((p) => p.credit_card_id === card && p.reference_month === month) as { id?: string } | undefined;
    return !!paid?.id && used.has(`c:${paid.id}`);
  }
  function linkedPayment(i: MonthItem) {
    const p = (data.payments ?? []).find((x) => x.source_type === i.payType && x.source_id === i.refId && x.month_key === i.monthKey);
    return !!p && used.has(`o:${p.id}`);
  }
  return { rows, duplicates };
}

function billActive(r: { start_date: string; end_date: string | null }, mi: number) {
  return mi >= monthIndexOf(r.start_date) && (!r.end_date || mi <= monthIndexOf(r.end_date));
}

/** Resumo do que será gravado. */
export function summarizeReview(rows: { line: StatementLine; choice: Choice | null }[]) {
  const out = { expenses: 0, expenseTotal: 0, incomes: 0, incomeTotal: 0, known: 0, transfers: 0 };
  for (const { line, choice } of rows) {
    if (!choice) continue;
    if (choice.do === "expense") { out.expenses++; out.expenseTotal += Math.abs(line.amount); }
    else if (choice.do === "income") { out.incomes++; out.incomeTotal += line.amount; }
    else if (choice.do === "account") out.transfers++;
    else out.known++;
  }
  return { ...out, expenseTotal: Math.round(out.expenseTotal * 100) / 100, incomeTotal: Math.round(out.incomeTotal * 100) / 100 };
}

/** Formato que a função import_statement do banco recebe. */
export function toPayload(row: ReviewRow, choice: Choice): Record<string, unknown> {
  const base = { date: row.line.date, description: row.line.description, amount: row.line.amount, position: row.position, merchant_key: row.merchantKey, title: row.title };
  switch (choice.do) {
    case "expense": return { ...base, action: "transaction", category_id: choice.category };
    case "income": return { ...base, action: "transaction", category_id: null };
    case "account": return { ...base, action: "transfer", ref: choice.id };
    case "payment": return { ...base, action: "payment", source_type: choice.type, ref: choice.id, month_key: choice.month };
    case "invoice": return { ...base, action: "invoice", ref: choice.card, month_key: choice.month };
    case "linked": return { ...base, action: "linked", ref: choice.income };
    case "existing": return { ...base, action: "existing_transaction", ref: choice.id };
    case "existingTransfer": return { ...base, action: "existing_transfer", ref: choice.id };
  }
}
