import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, PageHeader, ProgressBar } from "@/components/app/ui";
import { BorrowForm, useEnvelopeCategories, useEnvelopeLoans } from "@/components/app/Envelopes";
import { Maneuvers } from "@/components/app/PaymentLists";
import { Orbit } from "@/components/app/Orbit";
import { QuickEntry } from "@/components/app/QuickEntry";
import { Segmented } from "@/components/app/Segmented";
import { useFinance } from "@/lib/data/useFinance";
import { useTable, useTableMutations } from "@/lib/data/tables";
import {
  FRONTS, blackBox, calculateAccountBalances, calculateCardInvoices, calculateEnvelopes, calculateMonthlyBalance,
  cardLimitUsage, currentMonthIndex, dailyAverage, frontSummary, invoicePaymentsForBalance, statementMovements,
  missionProbability, pendingReimbursements, todaySaoPaulo, topExpenses,
} from "@/lib/finance/engine";
import type { Account, StoredLine } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";
import { cn } from "@/lib/utils";

type Paid = { id: string; credit_card_id: string; reference_month: string; paid_on: string | null; account_id: string | null; paid_amount?: number | null };
type Transfer = { id: string; from_account_id: string | null; to_account_id: string | null; amount: number; date: string };

const shortMoney = (v: number) => v.toLocaleString("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const HIDE_KEY = "discovery:ocultar-valores";
const FRONT_OPTIONS = [{ value: "all", label: "Tudo" }, ...FRONTS];

/** Valor em dinheiro: fica borrado quando o usuário oculta os valores. */
const V = ({ children }: { children: ReactNode }) => <span className="v">{children}</span>;

function Block({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return <section><div className="block-title"><h2>{title}</h2>{note && <p>{note}</p>}</div>{children}</section>;
}

export function MissionDashboard() {
  const { data, isLoading } = useFinance();
  const cats = useEnvelopeCategories();
  const loans = useEnvelopeLoans();
  const loanMutations = useTableMutations("envelope_loans");
  const accountsQuery = useTable<Account>("accounts");
  const accounts = accountsQuery.data ?? [];
  const paid = useTable<Paid>("card_invoices").data ?? [];
  const transfers = useTable<Transfer>("transfers", "date").data ?? [];
  const statement = useTable<StoredLine>("statement_lines", "date").data ?? [];
  const counter = useRef<HTMLElement>(null);

  const curMi = currentMonthIndex();
  const [mi, setMi] = useState(curMi);
  const [front, setFront] = useState("all");
  const [entry, setEntry] = useState(false);
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && localStorage.getItem(HIDE_KEY) === "1");
  const months = useMemo(() => [5, 4, 3, 2, 1, 0].map((d) => calculateMonthlyBalance(data, mi - d, [], curMi)), [data, mi, curMi]);

  if (isLoading || accountsQuery.isLoading) return <><PageHeader title="Missão" /><Empty>Carregando…</Empty></>;

  const month = months[5]!;
  const previous = months[4]!;
  const today = todaySaoPaulo();
  const view = frontSummary(month, front);
  const before = frontSummary(previous, front);
  const probability = missionProbability(month);
  const noIncome = front !== "all" && view.income === 0;
  const change = before.expense > 0 ? Math.round(((view.expense - before.expense) / before.expense) * 100) : null;
  const burn = months.map((m) => ({ key: m.key, label: m.label, value: frontSummary(m, front).expense, full: m.fullLabel }));
  const burnMax = Math.max(1, ...burn.map((b) => b.value));

  const envelopes = calculateEnvelopes(month, cats, undefined, loans);
  const sources = envelopes.filter((e) => e.categoryId && e.available > 0);
  const monthLoans = loans.filter((l) => l.month_key === month.key);
  const catName = (id: string | null | undefined) => cats.find((c) => c.id === id)?.name ?? "Sem categoria";
  const tanks = envelopes
    .map((e) => ({
      ...e,
      shown: front === "all" ? e.spent : view.items.filter((i) => i.group === "expense" && (i.categoryId ?? null) === e.categoryId).reduce((s, i) => s + i.amount, 0),
    }))
    .filter((e) => e.shown > 0 || (front === "all" && e.limit > 0))
    .sort((a, b) => b.shown - a.shown);
  const planned = envelopes.some((e) => e.limit > 0);

  const cards = data.cards ?? [];
  const invoices = calculateCardInvoices(cards, data.transactions, data.commitments, undefined, paid);
  const balances = calculateAccountBalances(accounts, data.transactions, today, [...invoicePaymentsForBalance(invoices, paid), ...statementMovements(statement)], transfers);
  const active = accounts.filter((a) => !a.archived);
  const cash = active.filter((a) => a.kind !== "investimento").reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
  const limits = cardLimitUsage(cards, data.transactions, data.commitments, paid);
  const sourceName = (accountId?: string | null, cardId?: string | null) =>
    cards.find((c) => c.id === cardId)?.name ?? accounts.find((a) => a.id === accountId)?.name;
  const box = blackBox({ month, transactions: data.transactions, accounts, transfers, cards, today });
  const reimbursable = pendingReimbursements(data.transactions);

  // Quem chegou por convite pode abrir uma família ainda sem dados: a tela mostra o caminho.
  const steps = [
    { done: data.incomes.length > 0, title: "Diga quanto entra", text: "A renda define o combustível do mês e a meta de guardar.", to: "/familia" as const, action: "Cadastrar renda" },
    { done: accounts.length > 0, title: "Cadastre uma conta", text: "Com o saldo de hoje, o Discovery calcula os próximos.", to: "/financeiro" as const, action: "Cadastrar conta" },
    { done: data.transactions.length > 0, title: "Registre o primeiro gasto", text: "Leva poucos segundos e mostra onde o dinheiro queima.", to: null, action: "Lançar gasto" },
  ];
  const starting = steps.some((s) => !s.done);
  const noData = data.incomes.length === 0 && accounts.length === 0 && data.transactions.length === 0 && data.recurring.length === 0;

  function toggleHidden() {
    localStorage.setItem(HIDE_KEY, hidden ? "0" : "1");
    setHidden(!hidden);
  }

  return (
    <div className={hidden ? "hide-values" : undefined}>
      <PageHeader title="Missão">
        <Segmented label="Frente" options={FRONT_OPTIONS} value={front} onChange={setFront} />
        <div className="stepper">
          <button type="button" className="press" aria-label="Mês anterior" onClick={() => setMi(mi - 1)}><ChevronLeft className="size-4" /></button>
          <b>{month.fullLabel}</b>
          <button type="button" className="press" aria-label="Próximo mês" onClick={() => setMi(mi + 1)}><ChevronRight className="size-4" /></button>
        </div>
        <Button variant="outline" size="icon" aria-pressed={hidden} aria-label={hidden ? "Mostrar valores" : "Ocultar valores"} onClick={toggleHidden}>{hidden ? <EyeOff /> : <Eye />}</Button>
        <Button onClick={() => setEntry(true)}><Plus /> Lançar</Button>
      </PageHeader>
      <QuickEntry open={entry} onOpenChange={setEntry} />

      <div className="space-y-16">
        <section className="hero">
          <div>
            <p className="text-sm text-muted-foreground">{noData ? "Sua missão começa aqui" : "Caminho até Marte neste mês"}</p>
            <p className="big">{probability === null ? "—" : <><span ref={counter}>0</span><sup>%</sup></>}</p>
            <p className="mt-4 max-w-sm text-muted-foreground">
              {probability === null
                ? "Cadastre a renda da família para calcular quanto guardar por mês."
                : <>Vocês separaram <b className="font-medium text-foreground"><V>{money(month.countedInvestment)}</V></b> dos <b className="font-medium text-foreground"><V>{money(month.target)}</V></b> da meta de guardar.{" "}
                  {month.countedInvestment === 0 && <Link to="/investimentos" className="text-primary underline-offset-4 hover:underline">Registrar um aporte</Link>}</>}
            </p>
          </div>
          <Orbit value={probability ?? 0} counter={counter} />
        </section>

        {starting && (
          <ol className="grid gap-px overflow-hidden rounded-[18px] border border-border bg-border md:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className="bg-background p-6">
                <p className="font-display text-3xl text-muted-foreground">{s.done ? "✓" : i + 1}</p>
                <p className="mt-3 font-medium">{s.title}</p>
                <p className="mt-1 mb-4 text-sm text-muted-foreground">{s.done ? "Pronto." : s.text}</p>
                {!s.done && (s.to ? <Button size="sm" variant="outline" asChild><Link to={s.to}>{s.action}</Link></Button>
                  : <Button size="sm" onClick={() => setEntry(true)}>{s.action}</Button>)}
              </li>
            ))}
          </ol>
        )}

        {!noData && (
          <>
            <section className="strip" aria-label="Telemetria">
              <div><span>Receita</span><b>{noIncome ? "—" : <V>{money(view.income)}</V>}</b><small>{noIncome ? "sem receita nesta frente" : <Link to="/familia" search={{ mes: month.key }} className="text-primary underline-offset-4 hover:underline">Ver o que soma aqui</Link>}</small></div>
              <div><span>Gasto</span><b><V>{money(view.expense)}</V></b><small>{change === null ? "sem mês anterior para comparar" : `${change > 0 ? "▲" : change < 0 ? "▼" : "="} ${Math.abs(change)}% sobre ${previous.label}`}</small></div>
              <div><span>Resultado</span><b>{noIncome ? "—" : <V>{money(view.result)}</V>}</b>
                <small className={noIncome ? "" : view.result < 0 ? "!text-destructive" : "!text-good"}>{noIncome ? "depende de receita na frente" : view.result < 0 ? "✕ falta dinheiro" : front === "all" ? "✓ depois de investir" : "✓ positivo"}</small></div>
              <div><span>Média por dia</span><b><V>{money(dailyAverage(view.items, month.key, today))}</V></b><small>sem fixas e parcelas</small></div>
            </section>

            <div className="split">
              <Block title="Próximas manobras" note="Atrasadas e dos próximos 30 dias"><Maneuvers data={data} front={front} /></Block>
              <Block title="Combustível restante">
                <p className="font-display text-5xl"><V>{money(cash)}</V></p>
                <p className="mt-1 mb-4 text-sm text-muted-foreground">Nas contas hoje, sem investimentos</p>
                {active.map((a) => (
                  <div key={a.id} className="line"><span className="grow">{a.name}</span><V>{money(balances.get(a.id) ?? 0)}</V></div>
                ))}
                {active.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma conta cadastrada.</p>}
                <div className="mt-6 space-y-4">
                  {limits.map((c) => (
                    <div key={c.id} className="card-face">
                      <div className="flex justify-between"><span>{c.name}</span><span className="text-sm text-muted-foreground">{c.limit > 0 ? `${c.pct}% usado` : "sem limite"}</span></div>
                      <div>
                        <p className="font-display text-2xl"><V>{money(c.used)}</V></p>
                        <ProgressBar className="my-2" value={c.pct} tone={c.pct >= 100 ? "destructive" : c.pct >= 85 ? "warn" : "primary"} />
                        <p className="text-sm text-muted-foreground">{c.limit > 0 ? <>de <V>{money(c.limit)}</V> de limite</> : "em faturas abertas"}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </Block>
            </div>

            <Block title="Nível de queima" note="Gasto de cada mês">
              <div className="bars">
                {burn.map((b, i) => (
                  <div key={b.key} data-current={i === 5} title={hidden ? b.full : `${b.full}: ${money(b.value)}`}>
                    <V>{shortMoney(b.value)}</V>
                    <i style={{ height: Math.max(2, Math.round((b.value / burnMax) * 165)), animationDelay: `${[0, 40, 75, 115, 150, 195][i]}ms` }} />
                  </div>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-6 text-center text-xs text-muted-foreground">{burn.map((b) => <span key={b.key}>{b.label}</span>)}</div>
            </Block>

            <Block title="Onde o combustível queima" note={monthLoans.length > 0
              ? <span className="text-destructive">Houve empréstimo entre envelopes: o plano do mês não está sendo respeitado.</span>
              : planned ? "Cada categoria é um tanque com limite" : <Link to="/planejamento" className="text-primary">Definir o limite de cada categoria</Link>}>
              {tanks.length === 0 && <p className="text-sm text-muted-foreground">Nenhum gasto neste mês.</p>}
              <div className="grid gap-x-12 gap-y-6 md:grid-cols-2">
                {tanks.map((e) => {
                  const share = view.expense > 0 ? Math.round((e.shown / view.expense) * 100) : 0;
                  const capped = front === "all" && e.limit > 0;
                  const over = capped && e.status === "estourado";
                  const near = capped && e.status === "acabando";
                  return (
                    <div key={e.categoryId ?? "none"}>
                      <div className="mb-2 flex justify-between gap-3"><span>{e.name}</span><V>{money(e.shown)}</V></div>
                      <ProgressBar value={capped ? e.usedPct : share} tone={over ? "destructive" : near ? "warn" : "primary"} />
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {over ? <span className="text-destructive">✕ passou <V>{money(-e.available)}</V> do limite</span>
                          : <>{near && <span className="text-warn">! acabando, </span>}{capped ? <>resta <V>{money(e.available)}</V> de <V>{money(e.limit)}</V></> : `${share}% do gasto do mês`}</>}
                      </p>
                      {over && e.categoryId && <BorrowForm target={e} sources={sources} monthKey={month.key} />}
                    </div>
                  );
                })}
              </div>
              {monthLoans.length > 0 && <div className="mt-6">{monthLoans.map((l) => (
                <div key={l.id} className="line text-sm">
                  <span className="grow">{catName(l.to_category_id)} pegou <V>{money(Number(l.amount))}</V> de {catName(l.from_category_id)}</span>
                  <Button size="sm" variant="ghost" onClick={() => loanMutations.remove.mutate(l.id)}>Desfazer</Button>
                </div>
              ))}</div>}
            </Block>

            <div className="split">
              <Block title="Maiores impactos no casco">
                {topExpenses(view.items).length === 0 && <p className="text-sm text-muted-foreground">Nenhum gasto neste mês.</p>}
                {topExpenses(view.items).map((i, idx) => {
                  const tx = i.source === "transaction" ? data.transactions.find((t) => t.id === i.refId) : undefined;
                  return (
                    <div key={idx} className="line">
                      <span className="grow">{i.label}<small>{[i.dueDate && dateBR(i.dueDate).slice(0, 5), catName(i.categoryId), sourceName(tx?.account_id, i.cardId)].filter(Boolean).join(" · ")}</small></span>
                      <span className="font-display text-lg"><V>{money(i.amount)}</V></span>
                    </div>
                  );
                })}
              </Block>
              <Block title="Caixa-preta">
                {reimbursable > 0 && <div className="line text-sm"><span className="dot" /><span className="grow">A receber de reembolsos: <V>{money(reimbursable)}</V></span></div>}
                {box.findings.map((f) => <div key={f} className="line text-sm"><span className="dot warn" /><span className="grow">{f}</span><Link to="/financeiro" className="text-primary">Ver</Link></div>)}
                {box.gaps.map((g) => <div key={g} className="line text-sm"><span className="dot" /><span className="grow">{g}</span></div>)}
                {box.findings.length + box.gaps.length === 0 && reimbursable === 0 && <div className={cn("line text-sm")}><span className="dot good" />Tudo registrado, nada faltando.</div>}
              </Block>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
