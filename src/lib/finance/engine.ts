/**
 * Motor financeiro central. TODAS as regras de cálculo vivem aqui.
 * Dashboard, Planejamento, Simulador, Relatórios e Objetivos usam estas funções.
 * Funções puras: recebem dados, devolvem resultados. Nada de acesso ao banco.
 */
import type {
  FinanceData,
  MonthItem,
  MonthResult,
  SimItem,
  HealthStatus,
  Goal,
  Debt,
  Income,
  Transaction,
} from "./types";

const MONTHS_PT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const MONTHS_PT_FULL = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

/** Índice absoluto de mês (ano*12 + mês0). */
export function monthIndexOf(date: string | Date): number {
  if (typeof date === "string") {
    const [y = 0, m = 1] = date.split("-").map(Number);
    return y * 12 + (m - 1);
  }
  return date.getFullYear() * 12 + date.getMonth();
}

export function currentMonthIndex(): number {
  return monthIndexOf(new Date());
}

export function monthLabel(mi: number, full = false): string {
  const y = Math.floor(mi / 12);
  const m = mi % 12;
  return full ? `${MONTHS_PT_FULL[m]} ${y}` : `${MONTHS_PT[m]}/${String(y).slice(2)}`;
}

export function monthKey(mi: number): string {
  return `${Math.floor(mi / 12)}-${String((mi % 12) + 1).padStart(2, "0")}`;
}

export function monthIndexToDate(mi: number, day = 1): string {
  return `${monthKey(mi)}-${String(day).padStart(2, "0")}`;
}

function activeBetween(start: string | null | undefined, end: string | null | undefined, mi: number) {
  if (start && mi < monthIndexOf(start)) return false;
  if (end && mi > monthIndexOf(end)) return false;
  return true;
}

const n = (v: unknown) => Number(v ?? 0) || 0;

/** Meta de investimento = % das receitas elegíveis. */
export function calculateInvestmentTarget(eligibleIncome: number, pct: number) {
  return round2((eligibleIncome * pct) / 100);
}

/** Quanto falta para a meta. O consórcio entra como parte da meta (não conta duas vezes). */
export function calculateInvestmentRemaining(target: number, countedInvestments: number) {
  return round2(Math.max(0, target - countedInvestments));
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

/** Itens simulados ativos no mês (offset relativo ao mês base). */
function simItemsForMonth(items: SimItem[], mi: number, baseMi: number): MonthItem[] {
  const offset = mi - baseMi;
  return items
    .filter((it) => offset >= it.start_offset && (it.months === 0 || offset < it.start_offset + it.months))
    .map((it) => ({
      label: it.name,
      amount: n(it.amount),
      group: it.kind === "income" ? "income" : "expense",
      source: "simulation",
      note: it.months > 0 ? `${offset - it.start_offset + 1}/${it.months}` : "simulado",
    }));
}

/** Data de hoje (YYYY-MM-DD) no fuso America/Sao_Paulo. */
export function todaySaoPaulo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}

/** Data de vencimento no mês, ajustando o dia ao último dia do mês. */
export function dueDateIn(mi: number, day: number | null | undefined): string {
  const y = Math.floor(mi / 12);
  const m = mi % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return monthIndexToDate(mi, Math.min(Math.max(1, day ?? 1), last));
}

function paymentOf(data: FinanceData, type: string, id: string, mi: number) {
  const key = monthKey(mi);
  return (data.payments ?? []).find((p) => p.source_type === type && p.source_id === id && p.month_key === key);
}

/** Campos de liquidação de uma ocorrência mensal (paga + data efetiva do pagamento). */
function settle(data: FinanceData, type: string, id: string, mi: number) {
  const p = paymentOf(data, type, id, mi);
  return {
    paid: !!p,
    paidAt: p?.paid_at ? todaySaoPaulo(new Date(p.paid_at)) : undefined,
    // Valor real daquele mês, vindo do extrato. Os outros meses seguem o cadastro.
    ...(p?.amount != null ? { amount: n(p.amount) } : {}),
  };
}

/**
 * Quanto uma fonte de renda gera num mês, respeitando vigência, frequência e status.
 * Rendas inativas ou fora do orçamento geram zero para a família.
 */
export function incomeAmountInMonth(inc: Income, mi: number): number {
  if (inc.active === false) return 0;
  const amount = n(inc.amount);
  const freq = inc.frequency ?? "monthly";
  if (freq === "monthly") return activeBetween(inc.start_date, inc.end_date, mi) ? amount : 0;
  if (freq === "annual") {
    if (!activeBetween(inc.start_date, inc.end_date, mi)) return 0;
    return monthIndexOf(inc.start_date) % 12 === mi % 12 ? amount : 0;
  }
  const step = freq === "weekly" ? 7 : 14;
  const monthStart = monthIndexToDate(mi, 1);
  const monthEnd = dueDateIn(mi, 31);
  let d = inc.start_date;
  if (d < monthStart) d = addDays(d, Math.ceil(daysBetween(d, monthStart) / step) * step);
  let count = 0;
  while (d <= monthEnd) {
    if (inc.end_date && d > inc.end_date) break;
    count++;
    d = addDays(d, step);
  }
  return round2(count * amount);
}

/** Só as fontes de renda cadastradas. A receita completa do mês é `calculateMonthlyBalance(...).income`. */
export function eligibleIncome(incomes: Income[], mi: number): number {
  return round2(incomes.filter((i) => i.in_budget).reduce((s, i) => s + incomeAmountInMonth(i, mi), 0));
}

/** Compromissos futuros (parcelas e recorrentes) num mês. */
export function calculateFutureCommitments(data: FinanceData, mi: number): MonthItem[] {
  const items: MonthItem[] = [];
  for (const c of data.commitments) {
    const first = monthIndexOf(c.first_due_date);
    const num = mi - first + 1;
    if (num < 1) continue;
    const isInstallment = c.kind === "installment" && c.installments_total != null;
    const total = c.installments_total ?? 1;
    // Parcelas pagas antes de o app acompanhar a compra.
    const before = (c.first_installment ?? 1) - 1;
    if (isInstallment && num > total) continue;
    const goal = !!c.counts_toward_goal;
    items.push({
      label: c.name,
      amount: n(c.installment_amount),
      group: goal ? "investment" : "expense",
      source: "commitment",
      note: isInstallment ? `${num + before}/${total + before}` : "recorrente",
      isLast: isInstallment && num === total,
      recurring: !isInstallment,
      refId: c.id,
      cardId: c.credit_card_id,
      memberId: c.member_id,
      categoryId: c.category_id,
      front: c.front,
      day: c.due_day ?? undefined,
      dueDate: dueDateIn(mi, c.due_day ?? Number(c.first_due_date.slice(8, 10))),
      ...settle(data, "commitment", c.id, mi),
      payType: "commitment",
      monthKey: monthKey(mi),
      countsTowardGoal: goal,
    });
  }
  for (const d of data.debts) {
    const first = monthIndexOf(d.first_due_date);
    const num = mi - first + 1;
    if (num < 1 || num > d.installments_total) continue;
    items.push({
      label: d.name,
      amount: n(d.installment_amount),
      group: "expense",
      source: "debt",
      note: `${num}/${d.installments_total}`,
      isLast: num === d.installments_total,
      refId: d.id,
      dueDate: dueDateIn(mi, Number(d.first_due_date.slice(8, 10))),
      ...(num <= d.installments_paid ? { paid: true } : settle(data, "debt", d.id, mi)),
      payType: "debt",
      monthKey: monthKey(mi),
    });
  }
  return items;
}

/**
 * Item pago no cartão segue a fatura: vence no vencimento dela e só fica pago quando ela é paga.
 * O gasto continua no mês da compra (ou da parcela). Cartão sem fechamento e vencimento não muda nada.
 */
function applyCardStatus(data: FinanceData, mi: number, items: MonthItem[]) {
  for (const it of items) {
    if (!it.cardId || it.group === "income" || !it.payType) continue;
    const card = data.cards?.find((c) => c.id === it.cardId);
    if (!card?.closing_day || !card.due_day) continue;
    const month = it.source === "transaction"
      ? it.invoiceMonth ?? invoiceMonthFor(it.dueDate!, card.closing_day)
      // Parcela/assinatura: a fatura vence no próprio mês da ocorrência.
      : monthKey(mi + (card.due_day > card.closing_day ? 0 : -1));
    const paidOn = data.cardPayments?.find(
      (p) => p.credit_card_id === card.id && p.reference_month === month && p.paid_on,
    )?.paid_on;
    it.dueDate = invoiceDueDate(month, card.closing_day, card.due_day);
    it.paid = !!paidOn;
    it.paidAt = paidOn ?? undefined;
    it.payType = "invoice";
  }
}

/** Balanço completo de um mês. Não depende de saldo bancário. */
export function calculateMonthlyBalance(
  data: FinanceData,
  mi: number,
  sim: SimItem[] = [],
  baseMi = currentMonthIndex(),
): MonthResult {
  const items: MonthItem[] = [];

  for (const inc of data.incomes) {
    if (!inc.in_budget) continue; // rendas fora do orçamento não entram
    const amt = incomeAmountInMonth(inc, mi);
    if (amt <= 0) continue;
    items.push({ label: inc.name, amount: amt, group: "income", source: "income", refId: inc.id, memberId: inc.member_id, day: inc.pay_day ?? undefined });
  }

  for (const r of data.recurring) {
    if (!activeBetween(r.start_date, r.end_date, mi)) continue;
    const isIncome = r.kind === "income";
    items.push({
      label: r.name,
      amount: n(r.amount),
      group: isIncome ? "income" : "expense",
      source: "recurring",
      note: "recorrente",
      recurring: true,
      refId: r.id,
      categoryId: r.category_id,
      front: r.front,
      day: r.day_of_month ?? undefined,
      ...(isIncome ? {} : {
        dueDate: dueDateIn(mi, r.day_of_month ?? Number(r.start_date.slice(8, 10))),
        ...settle(data, "recurring", r.id, mi),
        payType: "recurring" as const,
        monthKey: monthKey(mi),
      }),
    });
  }

  items.push(...calculateFutureCommitments(data, mi));

  for (const t of data.transactions) {
    if (monthIndexOf(t.date) !== mi) continue;
    const isIncome = t.kind === "income";
    items.push({
      label: t.description,
      amount: n(t.amount),
      group: isIncome ? "income" : "expense",
      source: "transaction",
      refId: t.id,
      memberId: t.member_id,
      categoryId: t.category_id,
      front: t.front,
      cardId: t.credit_card_id,
      invoiceMonth: t.invoice_month,
      day: Number(t.date.slice(8, 10)),
      ...(isIncome ? {} : {
        dueDate: t.date, paid: !!t.paid, payType: "transaction" as const,
        paidAt: t.paid && t.paid_at ? todaySaoPaulo(new Date(t.paid_at)) : undefined,
      }),
    });
  }

  let counted = 0;
  for (const it of items) if (it.countsTowardGoal) counted += it.amount;
  for (const inv of data.investments) {
    if (!activeBetween(inv.start_date, inv.end_date, mi)) continue;
    const amt = n(inv.monthly_contribution);
    if (amt <= 0) continue;
    if (inv.counts_toward_goal) counted += amt;
    items.push({
      label: inv.name,
      amount: amt,
      group: "investment",
      source: "investment",
      note: inv.counts_toward_goal ? "conta na meta" : undefined,
    });
  }

  applyCardStatus(data, mi, items);
  items.push(...simItemsForMonth(sim, mi, baseMi));

  const sum = (f: (i: MonthItem) => boolean) => round2(items.filter(f).reduce((s, i) => s + i.amount, 0));
  const income = sum((i) => i.group === "income");
  const expense = sum((i) => i.group === "expense");
  const investment = sum((i) => i.group === "investment");
  const paidExpense = sum((i) => i.group === "expense" && i.paid === true);
  const openExpense = round2(expense - paidExpense);
  const pendingCount = items.filter((i) => i.payType && !i.paid).length;
  const pct = n(data.settings?.investment_target_pct ?? 30);
  const target = calculateInvestmentTarget(income, pct);
  const remaining = calculateInvestmentRemaining(target, counted);
  const balance = round2(income - expense - investment);
  // Os investimentos contabilizados já foram descontados; reserva só o que falta da meta.
  const balanceAfterTarget = round2(balance - remaining);

  return {
    mi,
    key: monthKey(mi),
    label: monthLabel(mi),
    fullLabel: monthLabel(mi, true),
    items,
    income,
    expense,
    paidExpense,
    openExpense,
    pendingCount,
    investment,
    countedInvestment: round2(counted),
    target,
    targetPct: pct,
    remaining,
    balance,
    balanceAfterTarget,
    status: calculateFinancialHealth(balance, balanceAfterTarget),
  };
}

export interface DueItem extends MonthItem {
  dueDate: string;
  daysLate: number;
}

/** Pendências: vencidas (antes de hoje) e que vencem de hoje até hoje+3, sempre não pagas. */
export function listDueItems(data: FinanceData, today = todaySaoPaulo()) {
  const curMi = monthIndexOf(today);
  const limit = addDays(today, 3);
  const all: DueItem[] = [];
  for (let mi = curMi - 24; mi <= curMi + 1; mi++) {
    for (const it of calculateMonthlyBalance(data, mi, [], curMi).items) {
      if (!it.payType || it.paid || !it.dueDate || it.dueDate > limit) continue;
      all.push({ ...it, dueDate: it.dueDate, daysLate: Math.max(0, daysBetween(it.dueDate, today)) });
    }
  }
  all.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return {
    overdue: all.filter((i) => i.dueDate < today),
    soon: all.filter((i) => i.dueDate >= today),
  };
}

/** POSITIVO: cobre despesas e a meta. ATENÇÃO: cobre despesas mas não a meta. NEGATIVO: falta dinheiro. */
export function calculateFinancialHealth(balance: number, balanceAfterTarget: number): HealthStatus {
  if (balance < 0) return "negativo";
  if (balanceAfterTarget < 0) return "atencao";
  return "positivo";
}

export function projectMonths(data: FinanceData, count: number, sim: SimItem[] = [], start = currentMonthIndex()) {
  return Array.from({ length: count }, (_, i) => calculateMonthlyBalance(data, start + i, sim, start));
}

export interface HorizonSummary {
  months: number;
  label: string;
  income: number;
  expense: number;
  investment: number;
  balance: number;
  balanceAfterTarget: number;
  negativeMonths: number;
}

export const HORIZONS = [
  { months: 6, label: "6 meses" },
  { months: 12, label: "1 ano" },
  { months: 24, label: "2 anos" },
  { months: 60, label: "5 anos" },
];

export function summarize(results: MonthResult[], months: number, label: string): HorizonSummary {
  const slice = results.slice(0, months);
  const sum = (k: keyof MonthResult) => round2(slice.reduce((s, r) => s + (r[k] as number), 0));
  return {
    months,
    label,
    income: sum("income"),
    expense: sum("expense"),
    investment: sum("investment"),
    balance: sum("balance"),
    balanceAfterTarget: sum("balanceAfterTarget"),
    negativeMonths: slice.filter((r) => r.status === "negativo").length,
  };
}

/** Impacto de uma simulação nos horizontes, comparando com o planejamento real. */
export function calculateSimulationImpact(data: FinanceData, sim: SimItem[]) {
  const base = projectMonths(data, 60);
  const scen = projectMonths(data, 60, sim);
  const monthly = round2(scen[0]!.balance - base[0]!.balance);
  return {
    monthly,
    base,
    scenario: scen,
    horizons: HORIZONS.map((h) => {
      const b = summarize(base, h.months, h.label);
      const s = summarize(scen, h.months, h.label);
      return { ...h, base: b, scenario: s, delta: round2(s.balance - b.balance) };
    }),
  };
}

/**
 * Compra parcelada testada contra os próximos meses.
 * falta: algum mês passa a fechar negativo. aperta: cabe, mas come a meta de guardar. cabe: nem uma coisa nem outra.
 */
export function purchaseVerdict(data: FinanceData, purchase: { amount: number; installments: number; start_offset: number }, count = 12) {
  const sim: SimItem = {
    name: "Compra", kind: "expense", amount: round2(purchase.amount / purchase.installments),
    months: purchase.installments, start_offset: purchase.start_offset,
  };
  const months = Math.max(count, purchase.start_offset + purchase.installments);
  const base = projectMonths(data, months);
  const scenario = projectMonths(data, months, [sim]);
  const paying = scenario.slice(purchase.start_offset, purchase.start_offset + purchase.installments);
  const short = paying.find((m) => m.balance < 0);
  const tight = paying.find((m) => m.balanceAfterTarget < 0);
  const status: "falta" | "aperta" | "cabe" = short ? "falta" : tight ? "aperta" : "cabe";
  return { item: sim, status, month: short ?? tight, base: base.slice(0, count), scenario: scenario.slice(0, count) };
}

/** Limite seguro de gastos: o que sobra após despesas, investimentos e o que falta da meta. */
export function calculateSafeSpendingLimit(month: MonthResult) {
  return {
    limit: round2(Math.max(0, month.balanceAfterTarget)),
    steps: [
      { label: "Receitas previstas", value: month.income },
      { label: "Despesas previstas", value: -month.expense },
      { label: "Investimentos já previstos", value: -month.investment },
      { label: "Falta para a meta de investimento", value: -month.remaining },
    ],
  };
}

export function calculateGoalProjection(goal: Goal) {
  const target = n(goal.target_amount);
  const current = n(goal.current_amount);
  const monthly = n(goal.monthly_contribution);
  const progress = target > 0 ? Math.min(100, (current / target) * 100) : 0;
  const missing = Math.max(0, target - current);
  const monthsToReach = missing === 0 ? 0 : monthly > 0 ? Math.ceil(missing / monthly) : null;
  const eta = monthsToReach == null ? null : currentMonthIndex() + monthsToReach;
  let late = false;
  if (goal.target_date && eta != null) late = eta > monthIndexOf(goal.target_date);
  if (goal.target_date && monthsToReach == null && missing > 0) late = true;
  return { progress, missing: round2(missing), monthsToReach, eta, late };
}

export function calculateDebtProjection(debt: Debt) {
  const remainingInstallments = Math.max(0, debt.installments_total - debt.installments_paid);
  const payoffMi = monthIndexOf(debt.first_due_date) + debt.installments_total - 1;
  return {
    remainingInstallments,
    remainingAmount: round2(remainingInstallments * n(debt.installment_amount)),
    payoffMi,
    payoffLabel: monthLabel(payoffMi, true),
    progress: debt.installments_total ? (debt.installments_paid / debt.installments_total) * 100 : 0,
  };
}

/** Primeiro mês (até 24 à frente) em que a compra cabe sem deixar nenhum mês abaixo da meta. */
export function findPurchaseFit(data: FinanceData, amount: number, installments: number) {
  const per = amount / Math.max(1, installments);
  const proj = projectMonths(data, 24 + installments);
  for (let s = 0; s < 24; s++) {
    let ok = true;
    for (let k = 0; k < installments; k++) {
      if (proj[s + k]!.balanceAfterTarget - per < 0) {
        ok = false;
        break;
      }
    }
    if (ok) return { offset: s, mi: proj[s]!.mi, label: proj[s]!.fullLabel, perMonth: round2(per) };
  }
  return null;
}

/** Nível de gamificação a partir do XP. */
export function levelFromXp(xp: number) {
  const level = Math.floor(xp / 100) + 1;
  return { level, progress: xp % 100, next: level * 100 };
}

/**
 * Simula a quitação mês a mês. Parcelas normais seguem; o valor extra (mais as parcelas
 * liberadas de dívidas quitadas) amortiza a dívida-alvo: menor saldo (snowball) ou maior juros (avalanche).
 */
export function simulateDebtPayoff(debts: Debt[], extra: number, strategy: "snowball" | "avalanche") {
  const list = debts
    .map((d) => {
      const rem = Math.max(0, d.installments_total - d.installments_paid);
      return { name: d.name, bal: rem * n(d.installment_amount), pay: n(d.installment_amount), rate: n(d.interest_rate) / 100, done: 0 };
    })
    .filter((d) => d.bal > 0);
  let month = 0;
  let interest = 0;
  const order: { name: string; month: number }[] = [];
  while (list.some((d) => d.bal > 0.005) && month < 600) {
    month++;
    let pool = extra;
    for (const d of list) {
      if (d.bal <= 0.005) { pool += d.pay; continue; }
      const j = d.bal * d.rate;
      interest += j;
      d.bal += j;
      const p = Math.min(d.pay, d.bal);
      d.bal -= p;
      pool += d.pay - p;
    }
    const open = list.filter((d) => d.bal > 0.005)
      .sort((a, b) => (strategy === "snowball" ? a.bal - b.bal : b.rate - a.rate || a.bal - b.bal));
    for (const d of open) {
      if (pool <= 0) break;
      const p = Math.min(pool, d.bal);
      d.bal -= p;
      pool -= p;
    }
    for (const d of list) if (d.bal <= 0.005 && !d.done) { d.done = month; order.push({ name: d.name, month }); }
  }
  return { months: month, interest: round2(interest), order };
}

/* ===================== Fluxo de caixa (competência x caixa) ===================== */

export interface CashMonth {
  mi: number;
  key: string;
  label: string;
  /** Visão de competência do mês (orçamento). */
  budget: MonthResult;
  inflow: number;
  /** Saídas efetivas/previstas no caixa deste mês. */
  outflow: number;
  /** Parte das saídas que liquida contas de meses anteriores. */
  settledFromPrevious: number;
  net: number;
  /** Saldo operacional acumulado desde o marco zero (sem saldo bancário). */
  cumulative: number;
  /** Obrigações vencidas e não pagas ao fim do mês (ou hoje, no mês atual). */
  overdueOpen: number;
  /** Disponibilidade líquida = acumulado − vencidas em aberto. */
  liquid: number;
}

/** Marco zero: primeiro mês com dado cadastrado (limitado a 24 meses atrás). */
export function planningStartMonth(data: FinanceData, curMi: number): number {
  const dates = [
    ...data.incomes.filter((i) => i.in_budget).map((i) => i.start_date),
    ...data.recurring.map((r) => r.start_date),
    ...data.commitments.map((c) => c.first_due_date),
    ...data.debts.map((d) => d.first_due_date),
    ...data.investments.map((i) => i.start_date),
    ...data.transactions.map((t) => t.date),
  ].filter(Boolean) as string[];
  if (dates.length === 0) return curMi;
  return Math.min(curMi, Math.max(curMi - 24, Math.min(...dates.map(monthIndexOf))));
}

/**
 * Projeta caixa mês a mês desde o marco zero até curMi+count-1.
 * Regras: conta não paga não sai do caixa; ao ser paga, sai no mês do pagamento efetivo (uma vez só);
 * enquanto vencida, reduz a disponibilidade líquida. Meses futuros assumem pagamento em dia.
 */
export function projectCashFlow(
  data: FinanceData,
  count: number,
  today = todaySaoPaulo(),
  sim: SimItem[] = [],
): CashMonth[] {
  const curMi = monthIndexOf(today);
  const m0 = planningStartMonth(data, curMi);
  const last = curMi + count - 1;
  const budgets = new Map<number, MonthResult>();
  for (let mi = m0; mi <= last; mi++) budgets.set(mi, calculateMonthlyBalance(data, mi, sim, curMi));

  type P = MonthItem & { origin: number; eff: number | null };
  const payables: P[] = [];
  for (const [mi, b] of budgets) {
    for (const it of b.items) {
      if (!it.payType || it.group === "income") continue;
      const eff = it.paid ? (it.paidAt ? monthIndexOf(it.paidAt) : mi) : null;
      payables.push({ ...it, origin: mi, eff });
    }
  }
  // Fatura paga em parte: o que faltou sai do caixa na fatura seguinte, e não no dia do pagamento.
  const invoices = calculateCardInvoices(data.cards ?? [], data.transactions, data.commitments, last + 1, data.cardPayments);
  for (const next of invoices.filter((i) => i.carried > 0)) {
    const before = monthKey(monthIndexOf(`${next.month}-01`) - 1);
    const paidOn = (month: string) => data.cardPayments?.find((p) => p.credit_card_id === next.creditCardId && p.reference_month === month && p.paid_on)?.paid_on;
    const old = invoices.find((i) => i.creditCardId === next.creditCardId && i.month === before);
    const [was, now] = [paidOn(before), paidOn(next.month)];
    if (!old || !was || monthIndexOf(was) < m0) continue;
    const part = { label: "Saldo da fatura anterior", group: "expense" as const, source: "transaction" as const, origin: monthIndexOf(old.due) };
    payables.push({ ...part, amount: -next.carried, dueDate: old.due, eff: monthIndexOf(was) });
    payables.push({ ...part, amount: next.carried, dueDate: next.due, eff: now ? monthIndexOf(now) : null });
  }

  const out: CashMonth[] = [];
  let cumulative = 0;
  for (let mi = m0; mi <= last; mi++) {
    const b = budgets.get(mi)!;
    const inflow = b.income;
    let outflow = b.items.filter((i) => i.group !== "income" && !i.payType).reduce((s, i) => s + i.amount, 0);
    let settledFromPrevious = 0;
    for (const p of payables) {
      // Mês em que se espera pagar: o do vencimento (no cartão, o da fatura).
      const dueMi = p.dueDate ? monthIndexOf(p.dueDate) : p.origin;
      if (p.eff === mi) {
        outflow += p.amount;
        if (dueMi < mi) settledFromPrevious += p.amount;
      } else if (p.eff === null && dueMi === mi) {
        // Não paga: futuro assume pagamento em dia; no mês atual só o que ainda não venceu.
        if (mi > curMi || (mi === curMi && (p.dueDate ?? "") >= today)) outflow += p.amount;
      }
    }
    // Passado: aberto ao fim daquele mês. Atual/futuro: vencido antes de hoje e ainda não pago.
    const isOpen = (p: P) => mi < curMi
      ? (p.dueDate ?? "") <= dueDateIn(mi, 31) && (p.eff === null || p.eff > mi)
      : (p.dueDate ?? "") < today && p.eff === null;
    const overdueOpen = round2(payables.filter(isOpen).reduce((s, p) => s + p.amount, 0));
    const net = round2(inflow - outflow);
    cumulative = round2(cumulative + net);
    out.push({
      mi, key: monthKey(mi), label: monthLabel(mi), budget: b,
      inflow, outflow: round2(outflow), settledFromPrevious: round2(settledFromPrevious),
      net, cumulative, overdueOpen, liquid: round2(cumulative - overdueOpen),
    });
  }
  return out;
}

/* ---------------- Orçamento por envelopes ---------------- */

export interface EnvelopeCategory { id: string; name: string; kind: string; envelope_pct: number | string | null }

export interface Envelope {
  categoryId: string | null;
  name: string;
  pct: number;
  ceiling: number;
  spent: number;
  /** Recebido de outros envelopes e cedido a outros, no mês. */
  borrowed: number;
  lent: number;
  /** Teto depois dos empréstimos: teto + recebido − cedido. */
  limit: number;
  available: number;
  usedPct: number;
  status: "ok" | "acabando" | "estourado" | "sem_teto";
}

/** Fração do teto a partir da qual o envelope é sinalizado como "acabando". */
export const ENVELOPE_WARN = 0.85;

/**
 * Divide a renda prevista do mês entre as categorias de despesa conforme o % de cada envelope
 * e desconta tudo que foi lançado/previsto na categoria (fixas, parcelas e avulsos).
 * Despesas sem categoria vão para o envelope "Sem categoria" (sem teto).
 */
export interface EnvelopeLoan {
  month_key: string;
  from_category_id: string;
  to_category_id: string;
  amount: number | string;
}

export function calculateEnvelopes(
  month: MonthResult,
  categories: EnvelopeCategory[],
  extra?: { categoryId: string; amount: number },
  loans: EnvelopeLoan[] = [],
): Envelope[] {
  const borrowed = new Map<string, number>();
  const lent = new Map<string, number>();
  for (const l of loans) {
    if (l.month_key !== month.key) continue;
    borrowed.set(l.to_category_id, (borrowed.get(l.to_category_id) ?? 0) + Number(l.amount));
    lent.set(l.from_category_id, (lent.get(l.from_category_id) ?? 0) + Number(l.amount));
  }
  const spentBy = new Map<string, number>();
  for (const it of month.items) {
    if (it.group !== "expense") continue;
    const k = it.categoryId ?? "none";
    spentBy.set(k, (spentBy.get(k) ?? 0) + it.amount);
  }
  if (extra) spentBy.set(extra.categoryId, (spentBy.get(extra.categoryId) ?? 0) + extra.amount);
  const out: Envelope[] = [];
  for (const c of categories) {
    if (c.kind !== "expense") continue;
    const pct = n(c.envelope_pct);
    const spent = round2(spentBy.get(c.id) ?? 0);
    const inLoan = round2(borrowed.get(c.id) ?? 0);
    const outLoan = round2(lent.get(c.id) ?? 0);
    if (pct <= 0 && spent <= 0 && inLoan <= 0 && outLoan <= 0) continue;
    out.push(buildEnvelope(c.id, c.name, pct, round2((month.income * pct) / 100), spent, inLoan, outLoan));
  }
  const none = round2(spentBy.get("none") ?? 0);
  if (none > 0) out.push(buildEnvelope(null, "Sem categoria", 0, 0, none));
  return out.sort((a, b) => b.ceiling - a.ceiling || b.spent - a.spent);
}

function buildEnvelope(
  categoryId: string | null, name: string, pct: number, ceiling: number, spent: number, borrowed = 0, lent = 0,
): Envelope {
  const limit = round2(ceiling + borrowed - lent);
  const available = round2(limit - spent);
  const usedPct = limit > 0 ? (spent / limit) * 100 : spent > 0 || lent > 0 ? 100 : 0;
  const status: Envelope["status"] =
    ceiling <= 0 && borrowed <= 0 ? "sem_teto" : spent > limit ? "estourado" : limit > 0 && spent >= limit * ENVELOPE_WARN ? "acabando" : "ok";
  return { categoryId, name, pct, ceiling, spent, borrowed, lent, limit, available, usedPct, status };
}

/** Soma dos percentuais definidos (deve ficar até 100%). */
export function totalEnvelopePct(categories: EnvelopeCategory[]): number {
  return round2(categories.filter((c) => c.kind === "expense").reduce((s, c) => s + n(c.envelope_pct), 0));
}

/** Quanto da renda os envelopes usam. Arredonda antes de comparar: sobra de conversão não conta como excesso. */
export function envelopeShare(pcts: number[]): { total: number; free: number; over: boolean } {
  const total = round2(pcts.reduce((s, p) => s + p, 0));
  return { total, free: round2(100 - total), over: total > 100 };
}

/** Em quais envelopes uma compra cabe no mês: ordena do que mais sobra para o que menos sobra. */
export function suggestEnvelopes(envelopes: Envelope[], amount: number) {
  return envelopes
    .filter((e) => e.categoryId && e.limit > 0)
    .map((e) => ({ ...e, fits: e.available >= amount, after: round2(e.available - amount) }))
    .sort((a, b) => b.available - a.available);
}

// ---------- Saldo das contas ----------

/**
 * Saldo de cada conta em uma data (padrão: hoje, em São Paulo).
 * saldo = saldo inicial + entradas − saídas, considerando só:
 *  - lançamentos ligados à conta (account_id);
 *  - despesa somente quando paga, na data do pagamento (paid_at); receita na data do lançamento;
 *  - lançamentos no cartão (credit_card_id) não saem da conta: entram na fatura;
 *    o pagamento da fatura (invoicePayments) sai da conta na data do pagamento.
 * Movimentos anteriores à data do saldo inicial são ignorados.
 */
export function calculateAccountBalances(
  accounts: { id: string; opening_balance: number | string; opening_date: string }[],
  transactions: Transaction[],
  asOf: string = todaySaoPaulo(),
  invoicePayments: { account_id: string; date: string; amount: number }[] = [],
  transfers: { from_account_id: string | null; to_account_id: string | null; amount: number | string; date: string }[] = [],
): Map<string, number> {
  const movements = new Map<string, { date: string; signed: number }[]>();
  // Transferência sai de uma conta e entra na outra; não é receita nem despesa.
  for (const tr of transfers) {
    for (const [account, sign] of [[tr.from_account_id, -1], [tr.to_account_id, 1]] as const) {
      if (!account) continue;
      const list = movements.get(account) ?? [];
      list.push({ date: tr.date, signed: sign * Number(tr.amount) });
      movements.set(account, list);
    }
  }
  for (const pay of invoicePayments) {
    const list = movements.get(pay.account_id) ?? [];
    list.push({ date: pay.date, signed: -Number(pay.amount) });
    movements.set(pay.account_id, list);
  }
  for (const t of transactions) {
    if (!t.account_id || t.credit_card_id) continue;
    if (t.kind === "expense" && !t.paid) continue;
    const date = t.kind === "expense" && t.paid_at ? todaySaoPaulo(new Date(t.paid_at)) : t.date;
    const signed = t.kind === "income" ? Number(t.amount) : -Number(t.amount);
    const list = movements.get(t.account_id) ?? [];
    list.push({ date, signed });
    movements.set(t.account_id, list);
  }

  const out = new Map<string, number>();
  for (const a of accounts) {
    let balance = Number(a.opening_balance) || 0;
    for (const m of movements.get(a.id) ?? []) {
      if (m.date >= a.opening_date && m.date <= asOf) balance += m.signed;
    }
    out.set(a.id, round2(balance));
  }
  return out;
}

// ---------- Cartões e faturas ----------

export interface CardInvoice {
  creditCardId: string;
  /** Mês em que a fatura fecha, "AAAA-MM". */
  month: string;
  /** Data de fechamento, AAAA-MM-DD. */
  closing: string;
  /** Data de vencimento, AAAA-MM-DD. */
  due: string;
  /** Compras, parcelas e assinaturas, mais o que ficou da fatura anterior. */
  total: number;
  /** O que faltou pagar na fatura anterior. Não é gasto novo. */
  carried: number;
  items: number;
}

export interface InvoicePayment {
  credit_card_id: string;
  reference_month: string;
  paid_on: string | null;
  /** Vazio: a fatura foi paga por inteiro. */
  paid_amount?: number | string | null | undefined;
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const addMonth = (year: number, month: number, delta: number) => {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
};
const ymd = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, daysIn(year, month))).padStart(2, "0")}`;

/**
 * Fatura à qual uma compra pertence. Compra no dia do fechamento entra na fatura que fecha
 * naquele dia; depois do fechamento, entra na fatura do mês seguinte.
 */
export function invoiceMonthFor(purchaseDate: string, closingDay: number): string {
  const [y, m, d] = purchaseDate.split("-").map(Number) as [number, number, number];
  const target = d > closingDay ? addMonth(y, m, 1) : { year: y, month: m };
  return `${target.year}-${String(target.month).padStart(2, "0")}`;
}

/** Vencimento da fatura que fecha em `month`: no mesmo mês se o vencimento vier depois do fechamento; senão, no seguinte. */
export function invoiceDueDate(month: string, closingDay: number, dueDay: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const due = dueDay > closingDay ? { year: y, month: m } : addMonth(y, m, 1);
  return ymd(due.year, due.month, dueDay);
}

/**
 * Faturas de todos os cartões com dia de fechamento e vencimento. Cartão sem esses dias é ignorado.
 * Soma as compras lançadas no cartão e as parcelas/assinaturas (compromissos) ligadas a ele.
 * Nos compromissos, o 1º vencimento é o da fatura da primeira parcela; as seguintes vêm mês a mês.
 * Assinaturas sem fim são geradas até `horizonMi` (padrão: 12 meses à frente).
 */
export function calculateCardInvoices(
  cards: { id: string; closing_day: number | null; due_day: number | null }[],
  transactions: Transaction[],
  commitments: {
    credit_card_id: string | null;
    kind: string;
    installment_amount: number | string;
    installments_total: number | null;
    first_due_date: string;
  }[] = [],
  horizonMi: number = currentMonthIndex() + 12,
  payments: InvoicePayment[] = [],
): CardInvoice[] {
  const byCard = new Map<string, CardInvoice>();
  for (const card of cards) {
    const { closing_day: closingDay, due_day: dueDay } = card;
    if (!closingDay || !dueDay) continue;
    const add = (month: string, amount: number) => {
      const key = `${card.id}|${month}`;
      const [year, m] = month.split("-").map(Number) as [number, number];
      const inv = byCard.get(key) ?? {
        creditCardId: card.id,
        month,
        closing: ymd(year, m, closingDay),
        due: invoiceDueDate(month, closingDay, dueDay),
        total: 0,
        carried: 0,
        items: 0,
      };
      inv.total = round2(inv.total + amount);
      byCard.set(key, inv);
      return inv;
    };
    const addItem = (month: string, amount: number) => { add(month, amount).items += 1; };

    for (const t of transactions) {
      if (t.credit_card_id !== card.id) continue;
      // Entrada no cartão é estorno ou crédito: abate da fatura.
      addItem(t.invoice_month ?? invoiceMonthFor(t.date, closingDay), t.kind === "expense" ? Number(t.amount) : -Number(t.amount));
    }

    // Vencimento depois do fechamento: a fatura fecha no mês do vencimento; senão, no mês anterior.
    const shift = dueDay > closingDay ? 0 : -1;
    for (const c of commitments) {
      if (c.credit_card_id !== card.id) continue;
      const first = monthIndexOf(c.first_due_date);
      const count = c.kind === "installment" && c.installments_total != null
        ? c.installments_total
        : Math.max(0, horizonMi - first + 1);
      for (let k = 0; k < count; k++) addItem(monthKey(first + k + shift), Number(c.installment_amount));
    }

    // Pagou menos que o total: o resto passa para a fatura seguinte. Em ordem, porque uma pode empurrar a outra.
    // Pagar a mais não vira crédito: quase sempre é compra que falta lançar aqui.
    const mine = payments.filter((p) => p.credit_card_id === card.id && p.paid_on && p.paid_amount != null);
    for (const p of mine.sort((a, b) => a.reference_month.localeCompare(b.reference_month))) {
      const rest = round2((byCard.get(`${card.id}|${p.reference_month}`)?.total ?? 0) - Number(p.paid_amount));
      if (rest > 0) add(monthKey(monthIndexOf(`${p.reference_month}-01`) + 1), rest).carried = rest;
    }
  }
  return [...byCard.values()].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : a.creditCardId.localeCompare(b.creditCardId)));
}

/** Pagamentos de fatura viram saídas da conta escolhida, no dia do pagamento. */
export function invoicePaymentsForBalance(
  invoices: CardInvoice[],
  paid: { credit_card_id: string; reference_month: string; paid_on: string | null; account_id: string | null; paid_amount?: number | string | null }[],
): { account_id: string; date: string; amount: number }[] {
  const out: { account_id: string; date: string; amount: number }[] = [];
  for (const p of paid) {
    if (!p.paid_on || !p.account_id) continue;
    const inv = invoices.find((i) => i.creditCardId === p.credit_card_id && i.month === p.reference_month);
    const amount = p.paid_amount != null ? Number(p.paid_amount) : inv?.total;
    if (amount == null) continue;
    out.push({ account_id: p.account_id, date: p.paid_on, amount });
  }
  return out;
}

/** Linhas do extrato que não viraram lançamento (salário, contas fixas) também mudam o saldo da conta. */
export function statementMovements(
  lines: { action: string; account_id: string | null; date: string; amount: number | string }[],
): { account_id: string; date: string; amount: number }[] {
  return lines.flatMap((l) => (l.account_id && (l.action === "linked" || l.action === "payment") ? [{ account_id: l.account_id, date: l.date, amount: -Number(l.amount) }] : []));
}

// ---------- Missão (dashboard) ----------

export const FRONTS = [
  { value: "pessoal", label: "Pessoal" },
  { value: "casa", label: "Casa" },
  { value: "pj", label: "PJ" },
  { value: "reembolsavel", label: "Reembolsável" },
] as const;

const total = (items: MonthItem[]) => round2(items.reduce((s, i) => s + i.amount, 0));

/** Números de uma frente no mês (ou de tudo, com "all"). */
export function frontSummary(month: MonthResult, front: string) {
  const items = front === "all" ? month.items : month.items.filter((i) => i.front === front);
  const income = total(items.filter((i) => i.group === "income"));
  const expense = total(items.filter((i) => i.group === "expense"));
  return { items, income, expense, result: front === "all" ? month.balance : round2(income - expense) };
}

/** Quanto da meta de guardar do mês já foi alcançado (0 a 100). Sem meta, null. */
export function missionProbability(month: MonthResult): number | null {
  if (month.target <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((month.countedInvestment / month.target) * 100)));
}

/** Média por dia dos lançamentos avulsos (fixas e parcelas ficam fora). Mês aberto divide só pelos dias já passados. */
export function dailyAverage(items: MonthItem[], month: string, today: string = todaySaoPaulo()): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const days = today.startsWith(month) ? Number(today.slice(8, 10)) : daysIn(y, m);
  return round2(total(items.filter((i) => i.group === "expense" && i.source === "transaction")) / days);
}

export function topExpenses(items: MonthItem[], count = 4): MonthItem[] {
  return items.filter((i) => i.group === "expense").sort((a, b) => b.amount - a.amount).slice(0, count);
}

export type BillStatus = "paid" | "card" | "overdue" | "upcoming";

/** Contas recorrentes e parcelas do mês, com a situação de cada uma. */
export function expectedBills(items: MonthItem[], today: string = todaySaoPaulo()) {
  return items
    .filter((i) => i.group !== "income" && (i.source === "recurring" || i.source === "commitment" || i.source === "debt"))
    .map((item) => {
      const status: BillStatus = item.paid
        ? "paid"
        : item.dueDate && item.dueDate < today ? "overdue" : item.payType === "invoice" ? "card" : "upcoming";
      return { item, status };
    })
    .sort((a, b) => (a.item.dueDate ?? "").localeCompare(b.item.dueDate ?? ""));
}

/** Próximos pagamentos: contas vencidas ou a vencer e faturas em aberto, da mais antiga para a mais distante. */
export function nextManeuvers(data: FinanceData, today: string = todaySaoPaulo(), horizon = 30) {
  const curMi = monthIndexOf(today);
  const limit = addDays(today, horizon);
  const bills: DueItem[] = [];
  for (let mi = curMi - 24; mi <= curMi + Math.ceil(horizon / 28); mi++) {
    for (const it of calculateMonthlyBalance(data, mi, [], curMi).items) {
      if (!it.payType || it.payType === "invoice" || it.paid || !it.dueDate || it.dueDate > limit) continue;
      bills.push({ ...it, dueDate: it.dueDate, daysLate: Math.max(0, daysBetween(it.dueDate, today)) });
    }
  }
  const invoices = calculateCardInvoices(data.cards ?? [], data.transactions, data.commitments, undefined, data.cardPayments).filter(
    (inv) => inv.total > 0 && inv.due <= limit &&
      !(data.cardPayments ?? []).some((p) => p.credit_card_id === inv.creditCardId && p.reference_month === inv.month && p.paid_on),
  );
  return [
    ...bills.map((bill) => ({ type: "bill" as const, due: bill.dueDate, amount: bill.amount, bill })),
    ...invoices.map((invoice) => ({ type: "invoice" as const, due: invoice.due, amount: invoice.total, invoice })),
  ].sort((a, b) => a.due.localeCompare(b.due));
}

/** Limite usado por cartão: compras e parcelas em faturas ainda não pagas. Assinatura futura não consome limite. */
export function cardLimitUsage(
  cards: { id: string; name: string; credit_limit: number | string; closing_day: number | null; due_day: number | null }[],
  transactions: Transaction[],
  commitments: Parameters<typeof calculateCardInvoices>[2],
  paid: InvoicePayment[],
) {
  const open = (inv: CardInvoice) => !paid.some((p) => p.credit_card_id === inv.creditCardId && p.reference_month === inv.month && p.paid_on);
  // O que ficou de uma fatura paga em parte continua ocupando o limite.
  const carried = calculateCardInvoices(cards, transactions, commitments, undefined, paid).filter((inv) => inv.carried > 0 && open(inv));
  const installments = (commitments ?? []).filter((c) => c.kind === "installment" && c.installments_total != null);
  const invoices = calculateCardInvoices(cards, transactions, installments);
  return cards.map((card) => {
    const used = round2(
      invoices
        .filter((inv) => inv.creditCardId === card.id)
        .filter(open)
        .reduce((s, inv) => s + inv.total, 0)
        + carried.filter((inv) => inv.creditCardId === card.id).reduce((s, inv) => s + inv.carried, 0),
    );
    const limit = Number(card.credit_limit) || 0;
    return { id: card.id, name: card.name, used, limit, pct: limit > 0 ? Math.round((used / limit) * 100) : 0 };
  });
}

/** Valor de gastos reembolsáveis ainda não recebidos. */
export function pendingReimbursements(transactions: Transaction[]): number {
  return round2(
    transactions
      .filter((t) => t.kind === "expense" && t.front === "reembolsavel" && !t.reimbursed_on)
      .reduce((s, t) => s + Number(t.amount), 0),
  );
}

/** Uma compra parcelada no cartão vira compromisso: valor da parcela e vencimento da primeira fatura. */
export function cardInstallments(amount: number, count: number, date: string, card: { closing_day: number; due_day: number }) {
  return {
    installment_amount: round2(amount / count),
    installments_total: count,
    first_due_date: invoiceDueDate(invoiceMonthFor(date, card.closing_day), card.closing_day, card.due_day),
  };
}

const STALE_DAYS = 45;

/** Caixa-preta: o que pode estar deixando os números incompletos. */
export function blackBox(input: {
  month: MonthResult;
  transactions: Transaction[];
  accounts: { id: string; name: string; opening_date: string; archived?: boolean }[];
  transfers: { from_account_id: string | null; to_account_id: string | null; date: string }[];
  cards: { name: string; closing_day: number | null; due_day: number | null }[];
  today?: string;
}) {
  const today = input.today ?? todaySaoPaulo();
  const expenses = input.transactions.filter((t) => t.kind === "expense" && t.date.startsWith(input.month.key));
  const findings: string[] = [];
  const add = (count: number, one: string, many: string) => {
    if (count > 0) findings.push(`${count} ${count === 1 ? one : many}`);
  };
  add(expenses.filter((t) => !t.category_id).length, "gasto sem categoria", "gastos sem categoria");
  add(expenses.filter((t) => !t.account_id && !t.credit_card_id).length, "gasto sem conta nem cartão", "gastos sem conta nem cartão");
  add(
    input.month.items.filter((i) => i.group === "expense" && !i.front && i.source !== "debt" && i.source !== "simulation").length,
    "gasto sem frente", "gastos sem frente",
  );

  const gaps: string[] = [];
  const since = addDays(today, -STALE_DAYS);
  for (const a of input.accounts) {
    if (a.archived || a.opening_date > since) continue;
    const moved =
      input.transactions.some((t) => t.account_id === a.id && t.date >= since) ||
      input.transfers.some((t) => (t.from_account_id === a.id || t.to_account_id === a.id) && t.date >= since);
    if (!moved) gaps.push(`${a.name} sem movimento há mais de ${STALE_DAYS} dias`);
  }
  for (const c of input.cards) {
    if (!c.closing_day || !c.due_day) gaps.push(`${c.name} sem dia de fechamento ou vencimento`);
  }
  return { findings, gaps };
}
