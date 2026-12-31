/**
 * Decide o que cada linha do extrato é, sem contar em dobro o que a família já cadastrou.
 * Funções puras: a tela mostra a sugestão e a pessoa confirma.
 */
import { calculateMonthlyBalance, daysBetween, dueDateIn, incomeAmountInMonth, invoiceDueDate, monthIndexOf, monthKey, type CardInvoice } from "@/lib/finance/engine";
import type { Account, Category, FinanceData, MonthItem, StoredLine } from "@/lib/finance/types";
import { money } from "@/lib/format";
import { isVague, type CatalogName } from "@/lib/setup";
import { PAYMENT, type InvoiceLine } from "./invoice";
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
  | { do: "existingTransfer"; id: string }
  | { do: "existingInstallment"; id: string }
  /** Despesa fixa que na verdade é cobrada neste cartão. */
  | { do: "moveBill"; id: string };

/** Gasto sem categoria ainda precisa de resposta: nada é gravado como "Outros". */
export const answered = (c: Choice | null | undefined): c is Choice => !!c && !(c.do === "expense" && !c.category);

export type Group = "ask" | "known" | "parcel" | "out" | "in" | "skip";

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
  /** `category`: a resposta é uma categoria; `suggest` é um nome que a família ainda não tem. */
  question?: { text: string; category?: boolean; suggest?: string | undefined; options: { label: string; choice: Choice }[] } | undefined;
  installment?: InvoiceLine["installment"];
}

export interface ClassifyContext {
  account: Account;
  accounts: Account[];
  categories: Category[];
  data: FinanceData;
  transfers: { id: string; from_account_id: string | null; to_account_id: string | null; amount: number | string; date: string }[];
  invoices: CardInvoice[];
  stored: StoredLine[];
  /** Nomes de quem usa e dos membros: dinheiro entre contas da família não é renda nem gasto. */
  family?: string[] | undefined;
}

const n = (v: unknown) => Number(v ?? 0) || 0;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Prefixos que o banco põe antes do nome de quem recebeu. */
const PREFIX = /^(PAGAMENTO COM PIX|ENVIOU DINHEIRO PARA|RECEBEU DINHEIRO DE|RSCSS|RSCCS|RSHOP|REDSHOP|PIX QRS|PIX QR CODE|PIX TRANSF(ERENCIA)?|PIX ENVIADO|PIX RECEBIDO|PIX|COMPRA (NO )?(CARTAO|DEBITO)|COMPRA|DEB(ITO)? AUT(OMATICO)?|SISPAG|DA|TED|DOC|TRANSF(ERENCIA)?|PAG(TO|AMENTO)?( DE)?( BOLETO| TITULO| CONTA)?|BOLETO|INT|TBI|SENT MONEY TO|RECEIVED MONEY FROM|CARD TRANSACTION OF [\d.,]+ [A-Z]{3} ISSUED BY)\b[\s.\-:]*/;
/** Intermediários que aparecem antes do nome da loja no cartão. */
const GATEWAY = /^(MP|PAG|PG|EC|DL|ZP|TON|STONE|SUMUP|PAYPAL|PAGSEGURO|MERCADOPAGO) ?\*\s*/;

export function merchantKey(description: string): string {
  let s = normalize(description).replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, " ").replace(/ WITH REFERENCE\b.*$/, "");
  for (let i = 0; i < 2; i++) s = s.replace(PREFIX, "").replace(GATEWAY, "");
  s = s.replace(/[^A-Z ]+/g, " ").replace(/\s+/g, " ").trim();
  return s || normalize(description);
}

const CONVERTED = /\bCONVERT(ID[OA]S?|ED)\b/;
const LOWER = new Set(["DE", "DA", "DO", "DOS", "DAS", "E"]);
export function prettyTitle(description: string): string {
  const d = normalize(description);
  if (CONVERTED.test(d)) return `Conversão de ${/\b(?!BRL)[A-Z]{3}\b(?= (CONVERTID|TO|PARA))/.exec(d)?.[0] ?? "moeda"}`;
  const name = merchantKey(description).replace(/ COM( BR)?$/, "").split(" ").map((w, i) => (i && LOWER.has(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(" ");
  if (/^PIX (TRANSF|ENVIADO|RECEBIDO)/.test(d)) return `Pix ${name}`;
  return name;
}

/** A ordem importa: o primeiro que combinar vence. */
const HINTS: [RegExp, CatalogName][] = [
  [/\b(TAR(IFA)?\b|IOF\b|JUROS|ANUIDADE|PACOTE|ENCARGO|MULTA|IPVA|IPTU|DARF|DETRAN|SEFAZ|LICENCIAMENTO)/, "Impostos e tarifas"],
  [/\b(PET\b|PETS|PETZ|PETSHOP|PETLOVE|COBASI|VETERIN|RACAO|RACOES)/, "Pets"],
  [/\b(SUPERM|MERC\b|MERCADO\b(?! ?(LIVRE|PAGO))|MERCADINHO|MERCEARIA|HORTI|ATACAD|ASSAI|CARREFOUR|SACOLAO|PADARIA|PANIFIC|ACOUGUE|FEIRA|PAO DE ACUCAR|HIPER)/, "Supermercado"],
  [/\b(POSTO|COMBUST|UBER(?! ?EATS)|99 ?(APP|POP|TAXI|\*)|ESTACION|PEDAGIO|SEM PARAR|METRO\b|SHELL|IPIRANGA|OFICINA|AUTO ?PECAS|TAXI)/, "Transporte"],
  [/\b(DROG|FARMAC|HOSPITAL|CLINICA|LABORAT|DENTIST|ODONTO|MEDIC|UNIMED|AMIL\b)/, "Saúde"],
  [/\b(PIZZA|RESTAUR|CANTINA|LANCH|IFOOD|IFD\b|UBER ?EATS|BURG|CAFE|CHURRASC|SUSHI|BAR\b|SORVET|RAPPI|MC ?DONALD)/, "Restaurantes"],
  [/\b(NETFLIX|SPOTIFY|DISNEY|HBO|PRIME|YOUTUBE|GLOBOPLAY|APPLE|GOOGLE|ICLOUD|ASSINATURA)/, "Assinaturas"],
  [/\b(ENEL|CEMIG|CPFL|LIGHT\b|COPEL|ENERGIA|EQUATORIAL|NEOENERGIA|SABESP|SANEP|COPASA|CEDAE|AGUA\b|COMGAS|GAS\b|VIVO|CLARO|TIM\b|OI\b|INTERNET|TELEF)/, "Contas da casa"],
  [/\b(BRINQ|BABY|BEBE|FRALDA|RI ?HAPPY|KIDS|INFANTIL)/, "Filhos"],
  [/\b(ESCOLA|COLEGIO|FACULD|UNIVERS|CURSO|LIVRARIA|PAPELARIA)/, "Educação"],
  [/\b(CINE|TEATRO|INGRESSO|SHOW|HOTEL|PARQUE|VIAGE|AIRBNB|LATAM|GOL\b|AZUL\b)/, "Lazer"],
  [/\b(CALCAD|ROUPA|MODAS?\b|RENNER|RIACHUELO|MARISA|ZARA|CENTAURO|NETSHOES|HAVAIAN|BOUTIQUE)/, "Vestuário"],
  [/\b(SALAO|BARBE|CABEL|ESTETIC|PERFUM|BOTICARIO|SEPHORA|ACADEMIA|SMART ?FIT|MANICURE)/, "Cuidados pessoais"],
  [/\b(LEROY|MATERIAIS|CONSTRUC|MOVEIS|TOK ?STOK|CASAS BAHIA|FERRAGE|FERRAMENT|LOJA CASA)/, "Casa e manutenção"],
  [/\b(IGREJA|DIZIMO|DOACAO|FLORICULT|PRESENTE)/, "Presentes e doações"],
  [/\b(ALUGUEL|IMOBILI|CONDOMIN)/, "Moradia"],
];

const unknownText = (suggest: string | undefined) => (suggest ? "Você ainda não tem uma categoria para isso." : "Não reconheci este lugar. O que foi?");

/** Categoria usada da última vez para o mesmo estabelecimento, no extrato ou na fatura. */
function learnedCategories(stored: StoredLine[], data: FinanceData, cats: Category[]) {
  const learned = new Map<string, string>();
  for (const s of [...stored].sort((a, b) => a.date.localeCompare(b.date))) {
    const used = s.transaction_id ? data.transactions.find((x) => x.id === s.transaction_id && x.kind === "expense")?.category_id
      : s.commitment_id ? data.commitments.find((x) => x.id === s.commitment_id)?.category_id : null;
    if (used && cats.some((c) => c.id === used)) learned.set(s.merchant_key, used);
  }
  return learned;
}

function guessCategory(description: string, key: string, cats: Category[], learned: Map<string, string>): { category: string | null; suggest?: string | undefined } {
  const old = learned.get(key);
  if (old) return { category: old };
  const d = normalize(description);
  const hint = HINTS.find(([re]) => re.test(d))?.[1];
  const byName = cats.find((c) => normalize(c.name) === normalize(hint ?? "")) ?? cats.find((c) => d.includes(normalize(c.name)));
  return byName ? { category: byName.id } : { category: null, suggest: hint };
}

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

/** Entra no saldo da conta, mas não soma na receita. */
export const NOT_INCOME: Choice = { do: "linked", income: null };
const NOT_MINE = { label: "Não é gasto meu (vaquinha, acerto)", choice: NOT_INCOME };

export function classifyStatement(lines: StatementLine[], ctx: ClassifyContext): { rows: ReviewRow[]; duplicates: StatementLine[] } {
  const { account, categories, data, stored } = ctx;
  const cats = categories.filter((c) => c.kind === "expense" && !isVague(c.name));
  const others = ctx.accounts.filter((a) => a.id !== account.id && !a.archived);
  const slot = (l: { date: string; amount: number | string }) => `${l.date}|${n(l.amount).toFixed(2)}`;

  // Repetidas: mesmo dia e valor. Vale entre formatos, que descrevem a mesma compra de jeitos diferentes.
  const taken = new Map<string, Set<number>>();
  for (const s of stored) if (s.account_id === account.id) taken.set(slot(s), (taken.get(slot(s)) ?? new Set()).add(s.position));
  const before = new Map([...taken].map(([k, v]) => [k, v.size]));
  const seen = new Map<string, number>();

  // Categoria usada da última vez para o mesmo estabelecimento.
  const learned = learnedCategories(stored, data, cats);

  const used = new Set(stored.flatMap((s) => [
    s.transaction_id && `t:${s.transaction_id}`,
    s.transfer_id && s.account_id === account.id && `r:${s.transfer_id}`,
    s.obligation_payment_id && `o:${s.obligation_payment_id}`,
    s.card_invoice_id && `c:${s.card_invoice_id}`,
    s.income_id && `i:${s.income_id}:${s.date.slice(0, 7)}`,
  ].filter((x): x is string => !!x)));
  const names = (ctx.family ?? []).map((f) => normalize(f).split(/[^A-Z]+/).filter((w) => w.length > 2).slice(0, 2)).filter((f) => f.length);
  const inFamily = (d: string, key: string) => /^(PIX|TED|DOC|TRANSF|TBI|SENT MONEY|RECEIVED MONEY|ENVIOU|RECEBEU)/.test(d)
    && names.some((f) => key.split(" ")[0] === f[0] && f.every((w) => key.split(" ").includes(w)));
  /** A outra ponta da transferência, já importada em outra conta sem contar como renda nem gasto. */
  const otherSide = (line: StatementLine) => stored.find((s) => s.account_id && s.account_id !== account.id && s.action === "linked" && !s.income_id && !used.has(`l:${s.id}`)
    && same(n(s.amount), -line.amount) && Math.abs(daysBetween(s.date, line.date)) <= 1);
  const claim = (k: string) => { used.add(k); return true; };

  const guess = (description: string, key: string) => guessCategory(description, key, cats, learned);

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
    const { category, suggest } = debit ? guess(line.description, key) : { category: null, suggest: undefined };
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

    const family = inFamily(d, key);
    const pair = family ? otherSide(line) : undefined;
    if (pair && claim(`l:${pair.id}`)) {
      const other = ctx.accounts.find((a) => a.id === pair.account_id)?.name ?? "outra conta";
      return void known(NOT_INCOME, `Transferência ${debit ? "para" : "de"} ${other}`, `É a mesma que está no extrato de ${other}, em ${br(pair.date)}. Não conta como ${debit ? "gasto" : "renda"}.`);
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
      if (CONVERTED.test(d)) {
        rows.push({ ...row, group: "ask", choice: null, question: { text: "Você converteu outra moeda para reais. É dinheiro que você ganhou este mês?", options: [
          { label: "Sim, é renda", choice: { do: "income" } }, { label: "Não, eu já tinha guardado", choice: NOT_INCOME },
        ] } });
        return;
      }
      const like = !family && sources.some((s) => s.day && Math.abs(daysBetween(dueDateIn(mi, s.day), line.date)) <= 7 && Math.abs(value - s.amount) <= s.amount * 0.15 && !used.has(`i:${s.id}:${line.date.slice(0, 7)}`));
      if ((SALARY.test(d) || like) && sources.length) {
        rows.push({ ...row, group: "ask", choice: null, question: { text: "Faz parte de uma renda que você já cadastrou?", options: [
          ...sources.map((s) => ({ label: `Sim, ${s.name}`, choice: { do: "linked", income: s.id } as Choice })),
          { label: "Não, é dinheiro a mais", choice: { do: "income" } },
        ] } });
        return;
      }
      if (family) {
        rows.push({ ...row, group: "ask", choice: null, question: { text: "Veio de alguém da família. De qual conta?", options: [
          ...others.map((a) => ({ label: `Veio de ${a.name}`, choice: { do: "account", id: a.id } as Choice })),
          { label: "De uma conta que não está no Discovery", choice: NOT_INCOME },
          { label: "É renda nova", choice: { do: "income" } },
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
    const paidAs = (c: (typeof cards)[number]) => (data.cardPayments ?? []).find((p) => p.credit_card_id === c.card.id && p.reference_month === c.month && p.paid_amount != null);
    const exact = cards.find((c) => same(n(paidAs(c)?.paid_amount ?? c.total ?? -1), value));
    if (CARD_BILL.test(d) || exact) {
      const invoiceNote = (c: (typeof cards)[number]) => `Quita a fatura do ${c.card.name}. ${c.total != null && same(c.total, value) ? "As compras dela não entram de novo."
        : c.total != null ? `Você lançou ${money(c.total)} em compras nela; a diferença não aparece como gasto.` : "Não há compras lançadas nela, então esse valor não aparece como gasto."}`;
      const perCard = cards.filter((c, i) => cards.findIndex((x) => x.card.id === c.card.id) === i);
      // Um cartão só, mas com a fatura já paga: este pagamento deve ser de outro cartão.
      const alone = perCard.length === 1 && !(data.cardPayments ?? []).some((p) => p.credit_card_id === perCard[0]!.card.id && p.reference_month === perCard[0]!.month && p.paid_on);
      const pick = exact ?? (alone ? perCard[0] : perCard.find((c) => nameMatches(c.card.name.replace(/cart[aã]o|cr[eé]dito|banco/gi, " "), line.description)));
      if (pick) {
        claim(`v:${pick.card.id}:${pick.month}`);
        return void known({ do: "invoice", card: pick.card.id, month: pick.month }, "Fatura do cartão", invoiceNote(pick));
      }
      if (perCard.length) {
        rows.push({ ...row, title: "Fatura do cartão", group: "ask", choice: null, question: { text: "De qual cartão é esta fatura?", options: [
          ...perCard.map((c) => ({ label: c.card.name, choice: { do: "invoice", card: c.card.id, month: c.month } as Choice })),
          { label: "De um cartão que não está no Discovery, ou outro gasto", choice: fallback },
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
    if (family) {
      rows.push({ ...row, group: "ask", choice: null, question: { text: "Foi para alguém da família. Para qual conta?", options: [...toAccount,
        { label: "Para uma conta que não está no Discovery", choice: NOT_INCOME }, { label: "É um gasto", choice: { do: "expense", category: null } }] } });
      return;
    }
    if (!learned.has(key) && !category && /^(TED|DOC|TRANSF|TBI|PIX TRANSF|PIX ENVIADO|SENT MONEY|ENVIOU)/.test(d)) {
      rows.push({ ...row, group: "ask", choice: null, question: { text: "O que foi isso?", category: true, suggest, options: [...toAccount, NOT_MINE] } });
      return;
    }
    if (!category) return void rows.push({ ...row, group: "ask", choice: null, question: { text: unknownText(suggest), category: true, suggest, options: [] } });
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

export interface InvoiceContext {
  /** Nulo quando o cartão será criado. */
  card: { id: string } | null;
  /** Mês em que a fatura fecha e data em que vence. */
  month: string;
  due: string;
  categories: Category[];
  data: FinanceData;
  stored: StoredLine[];
}

/** Separa as linhas da fatura: perguntas, já cadastradas, parcelas, compras à vista, créditos e o que fica de fora. */
export function classifyInvoice(lines: InvoiceLine[], ctx: InvoiceContext): { rows: ReviewRow[]; duplicates: InvoiceLine[] } {
  const { card, data, stored } = ctx;
  const cats = ctx.categories.filter((c) => c.kind === "expense" && !isVague(c.name));
  const learned = learnedCategories(stored, data, cats);
  const slot = (l: { date: string; amount: number | string }) => `${l.date}|${n(l.amount).toFixed(2)}`;
  const mine = card ? stored.filter((s) => s.credit_card_id === card.id) : [];
  const taken = new Map<string, Set<number>>();
  for (const s of mine) if (s.invoice_month === ctx.month) taken.set(slot(s), (taken.get(slot(s)) ?? new Set()).add(s.position));
  const before = new Map([...taken].map(([k, v]) => [k, v.size]));
  const seen = new Map<string, number>();
  const used = new Set(mine.flatMap((s) => [s.transaction_id && `t:${s.transaction_id}`, s.commitment_id && s.invoice_month === ctx.month && `c:${s.commitment_id}`].filter((x): x is string => !!x)));

  // Compra e estorno do mesmo valor, no mesmo lugar, se anulam.
  const cancelled = new Set<InvoiceLine>();
  for (const credit of lines.filter((l) => l.amount > 0 && !PAYMENT.test(normalize(l.description)))) {
    const word = (x: InvoiceLine) => merchantKey(x.description).replace(/\b(ESTORNO|CANCELAMENTO|CREDITO|DE|COMPRA)\b/g, "").trim().slice(0, 8);
    const bought = lines.find((l) => l.amount < 0 && !l.installment && !cancelled.has(l) && same(-l.amount, credit.amount) && l.date <= credit.date && word(l) === word(credit));
    if (bought) { cancelled.add(bought); cancelled.add(credit); }
  }

  const duplicates: InvoiceLine[] = [];
  const rows: ReviewRow[] = [];
  lines.forEach((line, index) => {
    const key = merchantKey(line.description);
    const value = Math.abs(line.amount);
    const debit = line.amount < 0;
    const base = { key: `${index}`, line, position: 1, title: prettyTitle(line.description), merchantKey: key, installment: line.installment };
    const skip = (message: string) => void rows.push({ ...base, group: "skip", choice: null, fallback: { do: "income" }, message });
    if (!debit && PAYMENT.test(normalize(line.description))) return skip("Pagamento de fatura. Não é compra: ele aparece no extrato da conta.");
    if (cancelled.has(line)) return skip("Compra e estorno do mesmo valor se anulam.");

    const k = slot(line);
    const nth = (seen.get(k) ?? 0) + 1;
    seen.set(k, nth);
    if (nth <= (before.get(k) ?? 0)) { duplicates.push(line); return; }
    const positions = taken.get(k) ?? new Set<number>();
    while (positions.has(base.position)) base.position++;
    taken.set(k, positions.add(base.position));

    if (!debit) { rows.push({ ...base, installment: undefined, group: "in", choice: { do: "income" }, fallback: { do: "income" }, message: "Abate do total da fatura." }); return; }

    const { category, suggest } = guessCategory(line.description, key, cats, learned);
    const fallback: Choice = { do: "expense", category };
    const row: ReviewRow = { ...base, group: line.installment ? "parcel" : "out", choice: fallback, fallback };

    if (card && line.installment) {
      const { number, total } = line.installment;
      const old = data.commitments.filter((c) => {
        if (used.has(`c:${c.id}`) || c.credit_card_id !== card.id || c.kind !== "installment" || Math.abs(n(c.installment_amount) - value) > 0.05) return false;
        const first = c.first_installment ?? 1;
        return (c.installments_total ?? 0) + first - 1 === total && monthIndexOf(ctx.due) - monthIndexOf(c.first_due_date) + first === number;
      }).sort((a, b) => Number(nameMatches(b.name, line.description)) - Number(nameMatches(a.name, line.description)))[0];
      if (old) {
        used.add(`c:${old.id}`);
        return void rows.push({ ...row, group: "known", title: old.name, choice: { do: "existingInstallment", id: old.id }, message: `Parcela ${number} de ${total}, já contada no Discovery. Não entra de novo.` });
      }
    }
    // Assinatura já cadastrada neste cartão: o motor já a conta em toda fatura.
    const signed = card && !line.installment && data.commitments.find((c) => !used.has(`c:${c.id}`) && c.credit_card_id === card.id && c.kind !== "installment"
      && monthIndexOf(c.first_due_date) <= monthIndexOf(ctx.due) && nameMatches(c.name, line.description) && Math.abs(n(c.installment_amount) - value) <= value * 0.3);
    if (signed) {
      used.add(`c:${signed.id}`);
      const changed = !same(n(signed.installment_amount), value) ? ` O valor cadastrado é ${money(n(signed.installment_amount))}: atualize em Parcelas.` : "";
      return void rows.push({ ...row, group: "known", title: signed.name, choice: { do: "existingInstallment", id: signed.id }, message: `Assinatura já contada no Discovery. Não entra de novo.${changed}` });
    }
    // Despesa fixa cadastrada sem cartão: contaria duas vezes se a compra entrasse à parte.
    const bill = !line.installment && data.recurring.find((r) => !used.has(`r:${r.id}`) && r.kind === "expense" && billActive(r, monthIndexOf(ctx.due))
      && nameMatches(r.name, line.description) && Math.abs(n(r.amount) - value) <= value * 0.3);
    if (bill) {
      used.add(`r:${bill.id}`);
      return void rows.push({ ...row, group: "ask", choice: null, question: { text: `É a sua despesa fixa “${bill.name}”? Se for, ela passa a ser cobrada neste cartão e não conta duas vezes.`, options: [
        { label: "Sim, é ela", choice: { do: "moveBill", id: bill.id } }, { label: "Não, é outra compra", choice: { do: "expense", category } }] } });
    }
    if (card && !line.installment) {
      const manual = data.transactions.find((t) => !used.has(`t:${t.id}`) && t.credit_card_id === card.id && t.kind === "expense" && same(n(t.amount), value) && Math.abs(daysBetween(t.date, line.date)) <= 3);
      if (manual) {
        used.add(`t:${manual.id}`);
        return void rows.push({ ...row, group: "known", title: manual.description, choice: { do: "existing", id: manual.id }, message: `Você já tinha lançado em ${br(manual.date)}. Não entra de novo.` });
      }
    }
    if (!category) return void rows.push({ ...row, group: "ask", choice: null, question: { text: unknownText(suggest), category: true, suggest, options: [] } });
    rows.push(row);
  });
  return { rows, duplicates };
}

/** Outro cartão que já tem estas mesmas compras (data e valor). Pega o mesmo arquivo enviado para dois cartões. */
export function twinInvoice(lines: { date: string; amount: number | string }[], stored: StoredLine[], cardId: string | null): string | undefined {
  const key = (l: { date: string; amount: number | string }) => `${l.date}|${n(l.amount).toFixed(2)}`;
  const buys = [...new Set(lines.filter((l) => n(l.amount) < 0).map(key))];
  if (buys.length < 3) return undefined;
  const others = new Map<string, Set<string>>();
  for (const s of stored) if (s.credit_card_id && s.credit_card_id !== cardId) others.set(s.credit_card_id, (others.get(s.credit_card_id) ?? new Set()).add(key(s)));
  return [...others].find(([, set]) => buys.filter((b) => set.has(b)).length >= buys.length * 0.8)?.[0];
}

/** Fatura (mês em que fecha) cujo vencimento calculado fica mais perto do que está no arquivo. */
export function invoiceMonthOf(due: string, closingDay: number, dueDay: number): string {
  const mi = monthIndexOf(due);
  return [-2, -1, 0, 1].map((d) => monthKey(mi + d)).sort((a, b) =>
    Math.abs(daysBetween(invoiceDueDate(a, closingDay, dueDay), due)) - Math.abs(daysBetween(invoiceDueDate(b, closingDay, dueDay), due)))[0]!;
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
    case "expense": return row.installment ? { ...base, action: "installment", category_id: choice.category, ...row.installment } : { ...base, action: "transaction", category_id: choice.category };
    case "income": return { ...base, action: "transaction", category_id: null };
    case "account": return { ...base, action: "transfer", ref: choice.id };
    case "payment": return { ...base, action: "payment", source_type: choice.type, ref: choice.id, month_key: choice.month };
    case "invoice": return { ...base, action: "invoice", ref: choice.card, month_key: choice.month };
    case "linked": return { ...base, action: "linked", ref: choice.income };
    case "existing": return { ...base, action: "existing_transaction", ref: choice.id };
    case "existingInstallment": return { ...base, action: "existing_installment", ref: choice.id };
    case "moveBill": return { ...base, action: "move_bill", ref: choice.id };
    case "existingTransfer": return { ...base, action: "existing_transfer", ref: choice.id };
  }
}
