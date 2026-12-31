/** Leitura de fatura de cartão. Funções puras, sem acesso a arquivo nem banco. */
import { AMOUNT, normalize, parseAmount, parseDate, toWords, type Cell, type Statement } from "./parse";

export interface InvoiceLine {
  date: string;
  description: string;
  /** Com sinal, como no extrato: negativo é compra, positivo é crédito ou pagamento. */
  amount: number;
  installment?: { number: number; total: number } | undefined;
}
export interface InvoiceFile {
  lines: InvoiceLine[];
  due?: string | undefined;
  /** Total a pagar impresso na fatura. */
  total?: number | undefined;
  /** Outros totais impressos, usados só para conferir a leitura. */
  totals: number[];
  limit?: number | undefined;
  closingDay?: number | undefined;
  bank?: string | undefined;
  last4?: string | undefined;
}

const cents = (v: number) => Math.round(v * 100) / 100;
export const PAYMENT = /\b(PAGAMENTO|PAGTO|PGTO|PAG FATURA|PAYMENT)\b/;

/** "LOJA 03/10", "LOJA03/10", "Loja - Parcela 3/10", "Loja 3 de 10". */
export function parseInstallment(description: string): InvoiceLine["installment"] {
  const m = /(?:^|[^\d/])(\d{1,2}) ?(?:\/| DE ) ?(\d{1,2})\)?$/.exec(normalize(description));
  const [number, total] = [Number(m?.[1]), Number(m?.[2])];
  return m && total >= 2 && number >= 1 && number <= total ? { number, total } : undefined;
}
const withoutInstallment = (d: string) => d.replace(/[\s\-–(]*(?:parc(?:ela)?\.?\s*)?\d{1,2}\s?(?:\/|\sde\s)\s?\d{1,2}\)?$/i, "").trim();

type Raw = { date: string; description: string; amount: number; plus?: boolean; x?: number };

/** Cada banco usa um sinal: a maioria das linhas, fora pagamentos, é compra. */
function finish(raw: Raw[], extra: Omit<InvoiceFile, "lines">): InvoiceFile {
  const bought = raw.filter((l) => !PAYMENT.test(normalize(l.description)));
  const flip = bought.filter((l) => l.amount < 0).length > bought.length / 2;
  const lines = raw.map(({ plus, x: _x, ...l }): InvoiceLine => {
    const installment = parseInstallment(l.description);
    const amount = flip ? l.amount : plus ? Math.abs(l.amount) : -l.amount;
    return { date: l.date, description: (installment && withoutInstallment(l.description)) || l.description, amount: cents(amount), installment };
  });
  // Algumas faturas listam também a parcela do mês que vem: fica só a menor.
  const kept = lines.filter((l) => !l.installment || !lines.some((o) => o !== l && o.installment && o.date === l.date && o.amount === l.amount
    && normalize(o.description) === normalize(l.description) && o.installment.total === l.installment!.total && o.installment.number === l.installment!.number - 1));
  return { ...extra, lines: kept };
}

/** Fatura em OFX ou CSV: já vem como lista, sem vencimento nem limite. */
export function invoiceFromList(s: Statement): InvoiceFile {
  return finish(s.lines, { totals: [] });
}

const MONTH = /^(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[A-Z]*\.?$/;
const BANKS: [RegExp, string][] = [
  [/\bITAU/, "Itaú"], [/NUBANK|NU PAGAMENTOS/, "Nubank"], [/BRADESCO/, "Bradesco"], [/SANTANDER/, "Santander"], [/BANCO INTER\b/, "Inter"], [/CAIXA ECONOMICA/, "Caixa"],
  [/BANCO DO BRASIL/, "Banco do Brasil"], [/\bC6 ?BANK/, "C6"], [/PICPAY/, "PicPay"], [/MERCADO PAGO/, "Mercado Pago"], [/BANCO PAN\b/, "Pan"], [/SICREDI/, "Sicredi"], [/SICOOB/, "Sicoob"],
];

/** Data que começa na palavra `i`: "05/12", "05/12/2026", "05 dez", "5 de dez. 2026". */
function dateAt(words: Cell[], i: number): { text: string; length: number } | null {
  const at = (k: number) => normalize(words[k]?.text ?? "");
  const plain = /^\D{0,2}(\d{2}\/\d{2}(?:\/\d{4}|\/\d{2})?)[.,;:]?$/.exec(words[i]!.text);
  if (plain) return { text: plain[1]!, length: 1 };
  if (/^\d{2}\/[A-Z]{3}$/.test(at(i))) return { text: at(i), length: 1 };
  if (!/^\d{1,2}$/.test(at(i))) return null;
  const m = at(i + 1) === "DE" ? i + 2 : i + 1;
  if (!MONTH.test(at(m))) return null;
  const y = at(m + 1) === "DE" ? m + 2 : m + 1;
  const year = /^20\d{2}$/.test(at(y)) ? ` ${at(y)}` : "";
  return { text: `${at(i)} ${at(m).slice(0, 3)}${year}`, length: (year ? y : m) - i + 1 };
}

const FUTURE = /^(COMPRAS PARCELADAS\W+PROXIM|LANCAMENTOS FUTUROS|PROXIMAS FATURAS|PARCELAS? (A VENCER|FUTURAS?|DAS PROXIMAS))/;
const SECTION = /^(LANCAMENTOS|COMPRAS|TRANSACOES|PAGAMENTOS|PRODUTOS E SERVICOS|DESPESAS)\b/;
const NOISE = /^(TOTAL|TOTAIS|SUBTOTAL|LIMITE|SALDO|RESUMO|VENCIMENTO)\b/;
const GAP = 8;

/** Fatura em PDF. Aceita duas colunas de compras lado a lado na mesma página. */
export function parseInvoicePdf(rows: Cell[][], today: string): InvoiceFile {
  const pages = rows.map(toWords).filter((w) => w.length);
  const tail = (w: Cell[], i: number) => normalize(w.slice(i, i + 8).map((c) => c.text).join(" "));
  const text = pages.map((w) => normalize(w.map((c) => c.text).join(" "))).join("\n");
  const later = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;

  const dateValue = (w: Cell[], i: number) => { const d = dateAt(w, i); if (!d) return null;
    const v = parseDate(d.text, later); if (!v || /\d{4}/.test(d.text)) return v;
    // Sem ano: o mais perto de hoje.
    const near = parseDate(d.text, today); return near && Date.parse(today) - Date.parse(near) < Date.parse(v) - Date.parse(today) ? near : v; };
  const moneyValue = (w: Cell[], i: number) => (AMOUNT.test(w[i]!.text) ? Math.abs(parseAmount(w[i]!.text)!) : null);
  const dayValue = (w: Cell[], i: number) => { const d = dateAt(w, i); if (d) return Number(/^\d+/.exec(d.text)![0]); const n = /^(\d{1,2})[.,;]?$/.exec(w[i]!.text); return n && Number(n[1]) <= 31 ? Number(n[1]) : null; };
  /** Valor à direita do rótulo ou logo abaixo dele, na mesma coluna. */
  function near<T>(label: RegExp, value: (w: Cell[], i: number) => T | null): T[] {
    const out: T[] = [];
    pages.forEach((w, r) => w.forEach((cell, i) => {
      const found = label.exec(tail(w, i));
      if (!found || /ANTERIOR|MINIMO/.test(tail(w, i).slice(0, found[0].length + 12))) return;
      for (let j = i + 1; j < Math.min(w.length, i + 12); j++) { const v = value(w, j); if (v != null) return void out.push(v); }
      for (const below of pages.slice(r + 1, r + 4)) {
        const hit = below.map((c, j) => ({ off: Math.abs(c.x - cell.x), v: value(below, j) })).filter((x) => x.v != null && x.off < 100).sort((a, b) => a.off - b.off)[0];
        if (hit) return void out.push(hit.v!);
      }
    }));
    return out;
  }

  const due = near(/^(VENCIMENTO|VENCE\b|DATA DE VENCIMENTO)/, dateValue)[0];
  const main = near(/^(TOTAL (DESTA|DA|DA SUA|DE SUA) FATURA|VALOR (TOTAL )?(DESTA|DA|DA SUA) FATURA|TOTAL A PAGAR|O TOTAL DA SUA FATURA|FATURA NO VALOR DE)/, moneyValue);
  const totals = [...main, ...near(/^(TOTAL (DOS |DE )?(LANCAMENTOS|COMPRAS|GASTOS|DESPESAS)|VALOR DE R)/, moneyValue)];
  const limit = near(/^(LIMITE TOTAL|LIMITE DE CREDITO TOTAL|LIMITE DE CREDITO|LIMITE DO CARTAO|SEU LIMITE)/, moneyValue)[0];
  const best = near(/^MELHOR (DIA|DATA)/, dayValue)[0];
  const closingDay = near(/^(FECHAMENTO|FECHA (EM|DIA))/, dayValue)[0] ?? (best && best > 1 ? best - 1 : undefined);
  const last4 = /(?:FINAL|[X*]{4}[ .]?)\s?(\d{4})\b/.exec(text)?.[1];
  const bank = BANKS.find(([re]) => re.test(text))?.[1];

  const ref = due ?? today;
  const raw: Raw[] = [];
  let sections: { x: number; future: boolean }[] = [];
  const opens = (w: Cell[], i: number) => i === 0 || w[i]!.x - w[i - 1]!.right >= GAP;
  // Onde começa cada coluna de compras. Um valor depois do começo da próxima coluna é de outra compra.
  const columns = pages.flatMap((w) => w.flatMap((c, i) => (opens(w, i) && (normalize(c.text) === "DATA" || dateAt(w, i)) ? [c.x] : [])));
  for (const w of pages) {
    const starts = (i: number) => opens(w, i);
    w.forEach((c, i) => {
      if (!starts(i)) return;
      const t = tail(w, i);
      const future = FUTURE.test(t);
      if (future || SECTION.test(t)) sections = [...sections.filter((s) => Math.abs(s.x - c.x) >= 60), { x: c.x, future }];
    });
    let i = 0;
    while (i < w.length) {
      const found = (starts(i) || i === 0) ? dateAt(w, i) : null;
      const isAmount = (k: number) => k < w.length && (AMOUNT.test(w[k]!.text) || /^([+\-−–]|[+\-−–]?R\$)$/.test(w[k]!.text) && k + 1 < w.length && (AMOUNT.test(w[k + 1]!.text) || /^R\$$/.test(w[k + 1]!.text)));
      // O IOF das compras em outra moeda vem numa linha sem data.
      if (!found && starts(i) && /^REPASSE DE IOF/.test(tail(w, i))) {
        const at = w.findIndex((c, j) => j > i && AMOUNT.test(c.text));
        const last = raw.filter((l) => Math.abs((l.x ?? 0) - w[i]!.x) < 60).at(-1);
        if (at > 0 && parseAmount(w[at]!.text)) raw.push({ date: last?.date ?? ref, description: "Repasse de IOF", amount: parseAmount(w[at]!.text)!, x: w[i]!.x });
        i = at > 0 ? at + 1 : i + 1;
        continue;
      }
      if (!found) { i++; continue; }
      const x = w[i]!.x;
      let k = i + found.length;
      const from = k;
      let restart = false;
      while (k < w.length && !isAmount(k)) {
        // Outra data no começo de uma coluna: a linha da esquerda não era uma compra.
        if (k > from && starts(k) && dateAt(w, k) && !isAmount(k + dateAt(w, k)!.length)) { restart = true; break; }
        k++;
      }
      if (restart) { i = k; continue; }
      const description = w.slice(from, k).map((c) => c.text).join(" ").trim();
      let sign = "";
      let amount: number | null = null;
      while (k < w.length && isAmount(k)) {
        if (amount != null && starts(k) && columns.some((c) => c > w[k - 1]!.right && c <= w[k]!.x)) break;
        if (AMOUNT.test(w[k]!.text)) { amount = parseAmount(w[k]!.text); if (/^\+/.test(w[k]!.text)) sign = "+"; if (sign === "-") amount = -Math.abs(amount!);
          if (/^[-−–]$/.test(w[k + 1]?.text ?? "") && !AMOUNT.test(w[k + 2]?.text ?? "")) { amount = -Math.abs(amount!); k++; }
        } else if (/^[+\-−–]/.test(w[k]!.text)) sign = w[k]!.text[0] === "+" ? "+" : "-";
        k++;
      }
      i = Math.max(k, i + 1);
      const section = sections.filter((s) => Math.abs(s.x - x) < 60).at(-1) ?? sections.filter((s) => s.x <= x).sort((a, b) => b.x - a.x)[0];
      const name = normalize(description);
      const date = parseDate(found.text, ref);
      if (!amount || !date || section?.future || !/[A-Z]/.test(name) || NOISE.test(name)) continue;
      raw.push({ date, description, amount, plus: sign === "+", x });
    }
  }
  return finish(raw, { due, total: main[0], totals, limit, closingDay, bank, last4 });
}

export const invoiceSum = (lines: InvoiceLine[]) => cents(-lines.filter((l) => !(l.amount > 0 && PAYMENT.test(normalize(l.description)))).reduce((s, l) => s + l.amount, 0));

/**
 * Fatura com compras e nada a pagar: o banco zera o total quando ela é quitada antes do vencimento.
 * Devolve a data do pagamento, se ele estiver no arquivo.
 */
export function settledInvoice(f: InvoiceFile): { on?: string | undefined } | null {
  const sum = invoiceSum(f.lines);
  if (f.total == null || f.total >= 0.01 || sum <= 0) return null;
  const payments = f.lines.filter((l) => l.amount > 0 && PAYMENT.test(normalize(l.description)));
  const whole = payments.find((l) => Math.abs(l.amount - sum) < 0.01);
  if (whole) return { on: whole.date };
  // Paga em partes: vale o dia do último pagamento, se juntos eles cobrem a fatura.
  const parts = [...payments].sort((a, b) => a.date.localeCompare(b.date));
  for (let left = sum, i = parts.length - 1; i >= 0 && left > 0; i--) { left = cents(left - parts[i]!.amount); if (left === 0) return { on: parts.at(-1)!.date }; }
  return { on: undefined };
}

/** Pago antes do fechamento: o banco já desconta do total a pagar, mas as compras continuam valendo inteiras. */
export function paidAhead(f: InvoiceFile): number {
  const sum = invoiceSum(f.lines);
  if (f.total == null || f.total < 0.01 || !f.totals.some((t) => Math.abs(t - sum) < 0.01)) return 0;
  return Math.max(0, cents(sum - f.total));
}

/** Cartão cujo nome traz o final impresso na fatura. Dois do mesmo banco só se distinguem assim. */
export function cardOfInvoice<T extends { name: string }>(f: InvoiceFile, cards: T[]): T | undefined {
  const found = f.last4 ? cards.filter((c) => new RegExp(`\\b${f.last4}\\b`).test(c.name)) : [];
  return found.length === 1 ? found[0] : undefined;
}
export const suggestedCardName = (f: InvoiceFile) => (f.bank || f.last4 ? ["Cartão", f.bank, f.last4 && `final ${f.last4}`].filter(Boolean).join(" ") : "");

/** As compras precisam somar um dos totais impressos na fatura. `carried` é o que ficou da fatura anterior. */
export function checkInvoice(f: InvoiceFile, carried = 0): { status: "ok" | "none" } | { status: "mismatch"; difference: number } {
  // O total zerado da fatura quitada não serve para conferir as compras.
  const printed = (f.total != null ? [f.total, ...f.totals] : f.totals).filter((t) => !settledInvoice(f) || t >= 0.01);
  if (!printed.length) return { status: "none" };
  const sum = invoiceSum(f.lines);
  return printed.some((t) => Math.abs(t - sum) < 0.01 || Math.abs(t - sum - carried) < 0.01) ? { status: "ok" } : { status: "mismatch", difference: cents(printed[0]! - sum) };
}
