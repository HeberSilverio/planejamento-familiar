/** Leitura de extrato (OFX, CSV e texto posicionado de PDF). Funções puras, sem acesso a arquivo nem banco. */

export interface StatementLine {
  date: string;
  description: string;
  /** Com sinal: negativo saiu da conta. */
  amount: number;
}
export interface Checkpoint { date: string; balance: number }
export interface Statement {
  lines: StatementLine[];
  /** Saldo do banco no fim de cada dia informado. */
  balances: Checkpoint[];
  /** Saldo antes do primeiro movimento. */
  opening?: number | undefined;
  /** Moedas que o arquivo traz além do real. Essas linhas ficam de fora. */
  foreign?: string[] | undefined;
}
/** Pedaço de texto do PDF, com a posição horizontal e, quando conhecida, a altura na página. */
export interface Cell { text: string; x: number; right: number; y?: number }

const cents = (v: number) => Math.round(v * 100) / 100;

export const normalize = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\ufeff/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export const AMOUNT = /^[+\-−–]?(?:R\$)?[+\-−–]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}[+\-−–DC]?$/i;

/** "1.234,56", "-R$ 10,00", "10,00-", "10,00 D" e também "1234.56". */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/\s/g, "");
  const negative = /[-−–]/.test(s) || /D$/i.test(s) || /^\(.*\)$/.test(s);
  const digits = s.replace(/R\$/i, "").replace(/[^\d.,]/g, "");
  if (!/\d/.test(digits)) return null;
  const plain = /,\d{1,2}$/.test(digits) ? digits.replace(/\./g, "").replace(",", ".") : digits.replace(/,/g, "");
  const v = Number(plain);
  return Number.isFinite(v) ? cents(negative ? -v : v) : null;
}

const MONTHS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const iso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

/** Data no começo do texto. Sem ano, usa o mais recente que não passe de `ref`. */
export function parseDate(raw: string, ref: string): string | null {
  const s = normalize(raw);
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (isoMatch) return iso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  const m = /^(\d{1,2})[/\-. ](\d{1,2}|[A-Z]{3})[A-Z]*(?:[/\-. ](\d{4}|\d{2}))?(?![\d,])/.exec(s);
  if (!m) return null;
  const month = /\d/.test(m[2]!) ? Number(m[2]) : MONTHS.indexOf(m[2]!) + 1;
  if (!month) return null;
  if (m[3]) return iso(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), month, Number(m[1]));
  const year = Number(ref.slice(0, 4));
  const date = iso(year, month, Number(m[1]));
  return date && date > ref ? iso(year - 1, month, Number(m[1])) : date;
}

// ---------- OFX ----------

export function parseOfx(text: string): Statement {
  const tag = (block: string, name: string) => new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(block)?.[1]?.trim() ?? "";
  const day = (v: string) => (/^\d{8}/.test(v) ? iso(Number(v.slice(0, 4)), Number(v.slice(4, 6)), Number(v.slice(6, 8))) : null);
  const unescape = (v: string) => v.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const lines: StatementLine[] = [];
  for (const block of text.split(/<STMTTRN>/i).slice(1)) {
    const date = day(tag(block, "DTPOSTED"));
    const amount = parseAmount(tag(block, "TRNAMT"));
    if (!date || !amount) continue;
    const description = unescape(tag(block, "MEMO") || tag(block, "NAME")) || "Sem descrição";
    if (!/^SALDO\b/.test(normalize(description))) lines.push({ date, amount, description });
  }
  const ledger = text.split(/<LEDGERBAL>/i)[1] ?? "";
  const balance = parseAmount(tag(ledger, "BALAMT"));
  const asOf = day(tag(ledger, "DTASOF"));
  return { lines, balances: balance != null && asOf ? [{ date: asOf, balance }] : [] };
}

// ---------- CSV ----------

function splitCsv(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === sep && !quoted) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  return [...out, cur.trim()];
}

export function parseCsv(text: string, today: string): Statement {
  const raw = text.split(/\r?\n/).filter((l) => l.trim());
  const sep = [";", "\t", ","].map((s) => ({ s, n: raw.reduce((a, l) => a + splitCsv(l, s).length - 1, 0) })).sort((a, b) => b.n - a.n)[0]!.s;
  const rows = raw.map((l) => splitCsv(l, sep));
  const headAt = rows.findIndex((r) => r.some((c) => /^DAT[AE]\b/.test(normalize(c))) && r.some((c) => /VALOR|AMOUNT|CREDITO|DEBITO|ENTRADA|SAIDA/.test(normalize(c))));
  const head = headAt >= 0 ? rows[headAt]!.map(normalize) : [];
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const at = { date: col(/^DAT[AE]\b/), value: col(/^(?!.*US).*(VALOR|AMOUNT)/), credit: col(/CREDITO|ENTRADA/), debit: col(/DEBITO|SAIDA/), balance: col(/SALDO/), desc: col(/DESCRI|LANCAMENTO|HISTORICO|TITULO|TITLE|ESTABELEC|DETALHE/), parcel: col(/^PARCELA/), currency: col(/^(CURRENCY|MOEDA)$/), running: col(/^RUNNING BALANCE$/) };
  const running: (Checkpoint & { before: number })[] = [];
  const foreign = new Set<string>();
  const lines: StatementLine[] = [];
  const balances: Checkpoint[] = [];
  for (const r of rows.slice(headAt + 1)) {
    const dateAt = at.date >= 0 ? at.date : r.findIndex((c) => parseDate(c, today));
    const date = parseDate(r[dateAt] ?? "", today);
    if (!date) continue;
    const currency = normalize(r[at.currency] ?? "");
    if (currency && currency !== "BRL" && currency !== "R$") { foreign.add(currency); continue; }
    const numeric = (c: string | undefined) => (c && /^[+\-−(]?\s*(R\$)?\s*[+\-−]?\d[\d.,]*\)?\s*[-DC]?$/i.test(c) ? parseAmount(c) : null);
    const debit = numeric(r[at.debit]);
    const amount = at.value >= 0 ? numeric(r[at.value])
      : head.length ? numeric(r[at.credit]) || (debit ? -Math.abs(debit) : null)
      : r.map((c, i) => (i === dateAt ? null : numeric(c))).find((v) => v != null) ?? null;
    const description = at.desc >= 0 ? r[at.desc] ?? ""
      : r.filter((c, i) => i !== dateAt && numeric(c) == null && !parseDate(c, today)).sort((a, b) => b.length - a.length)[0] ?? "";
    if (/^SALDO\b/.test(normalize(description))) {
      const balance = numeric(r[at.balance]) ?? amount;
      if (balance != null) balances.push({ date, balance });
    } else if (amount) {
      const parcel = /\d+ ?(\/|de) ?\d+/i.exec(r[at.parcel] ?? "")?.[0];
      lines.push({ date, amount, description: `${description || "Sem descrição"}${parcel ? ` ${parcel}` : ""}` });
      const after = numeric(r[at.running]);
      if (after != null) running.push({ date, balance: after, before: cents(after - amount) });
    }
  }
  const others = foreign.size ? { foreign: [...foreign] } : {};
  if (!running.length) return { lines, balances, ...others };
  // Saldo depois de cada linha: vale o último de cada dia, na ordem em que aconteceram.
  if (running[0]!.date > running.at(-1)!.date) running.reverse();
  else if (running.length > 1 && running[0]!.date === running.at(-1)!.date && running[0]!.before === running[1]!.balance) running.reverse();
  return { lines, opening: running[0]!.before, balances: [...new Map(running.map((m) => [m.date, m.balance]))].map(([date, balance]) => ({ date, balance })), ...others };
}

// ---------- PDF ----------

type Column = { kind: "value" | "in" | "out" | "balance"; x: number; right: number };

function headerColumns(words: Cell[]): Column[] | null {
  const cols: Column[] = [];
  words.forEach((w, i) => {
    const t = normalize(w.text);
    const kind = /^SALDOS?\b/.test(t) ? "balance" : /^VALOR(ES)?\b/.test(t) ? "value" : /^(ENTRADAS?|CREDITOS?)\b/.test(t) ? "in" : /^(SAIDAS?|DEBITOS?)\b/.test(t) ? "out" : null;
    if (!kind) return;
    let right = w.right;
    for (let k = i + 1; k < words.length && /^(\(?R\$\)?|\(R\$|\(.*\))$/.test(words[k]!.text); k++) right = words[k]!.right;
    cols.push({ kind, x: w.x, right });
  });
  return cols.length > 1 || words.some((w) => normalize(w.text) === "DATA") && cols.length ? cols : null;
}

/** Quebra os pedaços em palavras, estimando a posição de cada uma. */
export function toWords(cells: Cell[]): Cell[] {
  const joined: Cell[] = [];
  for (const c of [...cells].sort((a, b) => a.x - b.x)) {
    const last = joined.at(-1);
    if (last && c.x - last.right < 1) { last.text += c.text; last.right = Math.max(last.right, c.right); } else joined.push({ ...c });
  }
  return joined.flatMap((c) => {
    const step = (c.right - c.x) / Math.max(1, c.text.length);
    return [...c.text.matchAll(/\S+/g)].map((m) => ({ text: m[0], x: c.x + m.index * step, right: c.x + (m.index + m[0].length) * step }));
  });
}

const NOISE = /^(TOTAL|TOTAIS|LIMITE|RESUMO|SUBTOTAL)\b/;

const OPERATION = /^\d{9,}$/;
/** Distância máxima entre linhas de um mesmo texto quebrado. */
const LEADING = 18;

/**
 * Extratos com o código da operação (Mercado Pago) quebram a descrição em linhas acima e abaixo do valor.
 * Junta o texto inteiro na linha do valor e tira o código.
 */
function joinDescriptions(rows: Cell[][]): Cell[][] {
  const y = (r: Cell[]) => r[0]?.y;
  const moves = rows.map((r) => r.some((c) => OPERATION.test(c.text.trim())) && r.some((c) => AMOUNT.test(c.text.replace(/\s/g, ""))));
  const head = rows.flatMap((r) => r.filter((c) => normalize(c.text) === "DESCRICAO"))[0];
  if (!head || !moves.some(Boolean) || rows.some((r) => y(r) == null)) return rows;
  const loose = rows.map((r, i) => !moves[i] && r.length === 1 && Math.abs(r[0]!.x - head.x) < 3);
  const near = (a: number, b: number) => { const gap = y(rows[a]!)! - y(rows[b]!)!; return gap >= 0 && gap <= LEADING; };
  const taken = new Set<number>();
  const joined = new Map<number, number[]>();
  moves.forEach((move, i) => {
    if (!move) return;
    const block = [i];
    for (let k = i - 1; k >= 0 && loose[k] && !taken.has(k) && near(k, k + 1); k--) block.unshift(k);
    for (let k = i + 1; k < rows.length && loose[k] && near(k - 1, k); k++) block.push(k);
    block.forEach((k) => taken.add(k));
    joined.set(i, block);
  });
  // Texto que ficou no fim da página pertence ao primeiro valor da página seguinte.
  loose.forEach((is, i) => {
    if (!is || taken.has(i)) return;
    const next = moves.findIndex((m, k) => m && k > i);
    if (next < 0 || y(rows[next]!)! <= y(rows[i]!)!) return;
    joined.get(next)!.splice(joined.get(next)!.findIndex((k) => k > i), 0, i);
    taken.add(i);
  });
  return rows.flatMap((r, i) => {
    const block = joined.get(i);
    if (!block) return taken.has(i) ? [] : [r];
    const isText = (c: Cell) => Math.abs(c.x - head.x) < 3;
    const text = block.flatMap((k) => rows[k]!.filter(isText).map((c) => c.text.trim())).join(" ");
    return [[...r.filter((c) => !isText(c) && !OPERATION.test(c.text.trim())), { text, x: head.x, right: head.x + 1 }]];
  });
}

/** Linhas do PDF, de cima para baixo. Serve para extratos em tabela com data, descrição e valor. */
export function parsePdfRows(file: Cell[][], today: string): Statement {
  const rows = joinDescriptions(file);
  const full = rows.flatMap((r) => r.map((c) => c.text).join(" ").match(/\b\d{2}\/\d{2}\/\d{4}\b/g) ?? []).map((d) => parseDate(d, today)!).filter((d) => d && d <= today).sort();
  const ref = full.at(-1) ?? today;
  const lines: StatementLine[] = [];
  const marks: (Checkpoint & { label: string; at: number })[] = [];
  let opening: number | undefined;
  let columns: Column[] = [];
  let current: string | null = null;
  let descX: number | null = null;
  let future = false;

  for (const row of rows) {
    const words = toWords(row);
    if (!words.length) continue;
    const text = normalize(words.map((w) => w.text).join(" "));
    // Valores no fim da linha: valor e, às vezes, saldo.
    const amounts: { value: number; x: number; right: number }[] = [];
    let end = words.length;
    while (end > 0) {
      const w = words[end - 1]!;
      if (AMOUNT.test(w.text)) amounts.unshift({ value: parseAmount(w.text)!, x: w.x, right: w.right });
      else if (/^[DC]$/i.test(w.text) && end > 1 && AMOUNT.test(words[end - 2]!.text)) {
        const v = parseAmount(words[end - 2]!.text)!;
        amounts.unshift({ value: /D/i.test(w.text) ? -Math.abs(v) : v, x: words[end - 2]!.x, right: w.right });
        end--;
      } else if (amounts.length && /^(R\$|[-−–]R\$)$/.test(w.text)) { if (w.text !== "R$") amounts[0]!.value = -Math.abs(amounts[0]!.value); }
      else if (amounts.length && /^[-−–]$/.test(w.text) && words[end - 1 + 1] && w.right + 12 > words[end]!.x) amounts[0]!.value = -Math.abs(amounts[0]!.value);
      else break;
      end--;
    }
    if (!amounts.length) {
      if (/LANCAMENTOS? FUTUROS?|SAIDAS FUTURAS|PROXIMOS LANCAMENTOS/.test(text)) future = true;
      else if (/^(EXTRATO|MOVIMENTACAO|LANCAMENTOS (DO|NO) PERIODO)/.test(text)) future = false;
      columns = headerColumns(words) ?? columns;
      const only = parseDate(text, ref);
      if (only) current = only;
      continue;
    }
    if (future) continue;

    let start = 0;
    let dated = false;
    for (const take of [1, 2, 3]) {
      const head = words.slice(0, take).map((w) => w.text).join(" ");
      const exact = /^\d{1,2}[/\-.](\d{1,2}|[A-Za-zç]{3})([/\-.]\d{2,4})?$/.test(head) || (take > 1 && /^\d{1,2} [A-Za-zç]{3}\.?( \d{4})?$/.test(head));
      const d = exact ? parseDate(head, ref) : null;
      if (d) { current = d; start = take; dated = true; }
    }
    const body = words.slice(start, end);
    const description = body.map((w) => w.text).join(" ").trim();
    const name = normalize(description);
    const nearest = (a: { x: number; right: number }, cols: Column[]) =>
      [...cols].sort((p, q) => Math.min(Math.abs(p.right - a.right), Math.abs(p.x - a.x)) - Math.min(Math.abs(q.right - a.right), Math.abs(q.x - a.x)))[0];
    // Linha só com a data e o saldo do dia.
    if (dated && !name && amounts.length === 1 && nearest(amounts[0]!, columns)?.kind === "balance") marks.push({ date: current!, balance: amounts[0]!.value, label: "DIA", at: lines.length });
    if (!current || !name) continue;

    if (/^SALDOS?\b/.test(name)) {
      const balance = amounts.at(-1)!.value;
      if (/ANTERIOR|INICIAL/.test(name)) opening ??= balance;
      else if (!/APLIC|BLOQ|PROVIS|LIMITE/.test(name)) marks.push({ date: current, balance, label: name, at: lines.length });
      continue;
    }
    if (NOISE.test(name)) continue;
    // Sem data na linha: só vale se a descrição estiver alinhada com as das linhas com data.
    if (dated) descX ??= body[0]!.x;
    else if (descX == null || Math.abs(body[0]!.x - descX) > 6) continue;

    let first = amounts[0]!;
    const split = columns.filter((c) => c.kind === "in" || c.kind === "out");
    let value = first.value;
    if (split.length === 2) {
      first = amounts.find((a) => a.value !== 0 && nearest(a, columns)?.kind !== "balance") ?? first;
      value = nearest(first, split)?.kind === "out" ? -Math.abs(first.value) : Math.abs(first.value);
    }
    if (value) lines.push({ date: current, amount: value, description });
    if (amounts.length > 1 && split.length !== 2) marks.push({ date: current, balance: amounts.at(-1)!.value, label: "LINHA", at: lines.length });
  }

  // Cada banco usa um rótulo de saldo; misturar rótulos daria conferência errada.
  const count = new Map<string, number>();
  for (const m of marks) count.set(m.label, (count.get(m.label) ?? 0) + 1);
  const label = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const descending = lines.length > 1 && lines[0]!.date > lines.at(-1)!.date;
  const byDay = new Map<string, number>();
  const used = marks.filter((x) => x.label === label);
  if (label === "DIA" && lines.length) {
    // O saldo na ponta mais antiga da lista, antes de qualquer movimento, é o de abertura.
    const edge = descending ? used.at(-1)! : used[0]!;
    if (edge.at === (descending ? lines.length : 0)) { opening ??= edge.balance; used.splice(used.indexOf(edge), 1); }
  }
  for (const m of used) if (!descending || !byDay.has(m.date)) byDay.set(m.date, m.balance);
  const balances = [...byDay].map(([date, balance]) => ({ date, balance })).sort((a, b) => a.date.localeCompare(b.date));
  const read: Statement = { lines, opening, balances };
  return label === "DIA" ? signed(read) : read;
}

/** O saldo do dia negativo pode vir só em vermelho, sem o sinal: os movimentos mostram qual é. */
function signed(s: Statement): Statement {
  const points = [...(s.opening != null ? [{ date: "", balance: s.opening }] : []), ...s.balances];
  const first = points[0];
  if (!first || points.length < 2) return s;
  for (const start of [first.balance, -first.balance]) {
    const out = [{ ...first, balance: start }];
    for (const b of points.slice(1)) {
      const a = out.at(-1)!;
      const now = cents(a.balance + s.lines.filter((l) => l.date > a.date && l.date <= b.date).reduce((sum, l) => sum + l.amount, 0));
      if (Math.abs(now) !== Math.abs(b.balance)) break;
      out.push({ ...b, balance: now });
    }
    if (out.length === points.length) return s.opening != null ? { ...s, opening: start, balances: out.slice(1) } : { ...s, balances: out };
  }
  return s;
}

/** Confere se os movimentos explicam a diferença entre os saldos informados pelo banco. */
export function checkStatement(s: Statement): { status: "ok" | "none" } | { status: "mismatch"; from: string; to: string; difference: number } {
  const marks = [...s.balances].sort((a, b) => a.date.localeCompare(b.date));
  const points = s.opening != null ? [{ date: "", balance: s.opening }, ...marks] : marks;
  if (points.length < 2) return { status: "none" };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const moved = s.lines.filter((l) => l.date > a.date && l.date <= b.date).reduce((sum, l) => sum + l.amount, 0);
    const difference = cents(b.balance - a.balance - moved);
    if (Math.abs(difference) >= 0.01) return { status: "mismatch", from: a.date || (s.lines.map((l) => l.date).sort()[0] ?? b.date), to: b.date, difference };
  }
  return { status: "ok" };
}
