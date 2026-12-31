import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { MonthDetail } from "@/components/app/PaymentLists";
import { EnvelopeConfig, EnvelopeList } from "@/components/app/Envelopes";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageHeader, Panel, StatusBadge, ProgressBar, Empty, statusText } from "@/components/app/ui";
import { useFinance } from "@/lib/data/useFinance";
import { useOptions } from "@/lib/data/options";
import { projectMonths, projectCashFlow, currentMonthIndex, monthIndexOf, calculateFutureCommitments, calculateSafeSpendingLimit } from "@/lib/finance/engine";
import { money, compactMoney } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/planejamento")({
  head: () => ({
    meta: [
      { title: "Plano — Discovery" },
      { name: "description", content: "Orçado vs. realizado e projeção de fluxo de caixa da família para 12 meses." },
      { property: "og:title", content: "Plano — Discovery" },
      { property: "og:description", content: "Orçado vs. realizado e projeção de fluxo de caixa da família para 12 meses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const { data, isLoading } = useFinance();
  const { categories } = useOptions();
  const months = useMemo(() => projectMonths(data, 12), [data]);
  const now = currentMonthIndex();
  const cashByKey = useMemo(() => new Map(projectCashFlow(data, 12).map((c) => [c.key, c])), [data]);
  const cur = months[0];
  const next = months[1];
  const [sel, setSel] = useState(0);
  const selected = months[sel] ?? cur;

  const budget = useMemo(() => {
    const map = new Map<string, { name: string; planned: number; actual: number }>();
    const get = (id: string | null | undefined) => {
      const key = id ?? "none";
      if (!map.has(key)) map.set(key, { name: categories.find((c) => c.id === id)?.name ?? "Sem categoria", planned: 0, actual: 0 });
      return map.get(key)!;
    };
    for (const r of data.recurring) {
      if (r.kind !== "expense") continue;
      if (monthIndexOf(r.start_date) > now || (r.end_date && monthIndexOf(r.end_date) < now)) continue;
      get(r.category_id).planned += Number(r.amount);
    }
    const active = new Set(calculateFutureCommitments(data, now).filter((i) => i.source === "commitment").map((i) => i.refId));
    for (const c of data.commitments) if (active.has(c.id)) get(c.category_id).planned += Number(c.installment_amount);
    for (const t of data.transactions) {
      if (t.kind !== "expense" || monthIndexOf(t.date) !== now) continue;
      get(t.category_id).actual += Number(t.amount);
    }
    return [...map.values()].sort((a, b) => b.planned + b.actual - (a.planned + a.actual));
  }, [data, categories, now]);

  const endings = useMemo(
    () => months.flatMap((m) => m.items.filter((i) => i.isLast).map((i) => ({ month: m.fullLabel, label: i.label, amount: i.amount }))),
    [months],
  );

  if (isLoading || !cur) return <Empty>Carregando…</Empty>;

  const route = months.map((m) => ({ mes: m.label, Acumulado: cashByKey.get(m.key)?.cumulative ?? 0 }));
  const cashNow = cashByKey.get(cur.key);
  const safe = calculateSafeSpendingLimit(cur);
  const chart = months.map((m) => ({ mes: m.label, Receitas: m.income, Despesas: m.expense, }));
  const totalPlanned = budget.reduce((s, b) => s + b.planned, 0);
  const totalActual = budget.reduce((s, b) => s + b.actual, 0);

  return (
    <>
      <PageHeader title="Plano">
        <StatusBadge status={cur.status} />
      </PageHeader>

      <section className="mb-12">
        <p className="text-sm text-muted-foreground">Sobra prevista em {cur.fullLabel}, depois da meta de guardar</p>
        <p className={`font-display text-5xl sm:text-6xl font-light ${cur.balanceAfterTarget < 0 ? "text-destructive" : ""}`}>{money(cur.balanceAfterTarget)}</p>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          São {money(cur.income)} de receitas menos {money(cur.expense)} de despesas{cur.investment > 0 && `, ${money(cur.investment)} de investimentos`} e {money(cur.remaining)} que faltam para a sua meta de guardar {cur.targetPct}%. Sem a meta, o mês fecha em <b className={cur.balance < 0 ? "text-destructive" : "text-good"}>{money(cur.balance)}</b>.{" "}
          <Link to="/configuracoes" className="text-primary underline underline-offset-4">Mudar a meta</Link>
        </p>
        <div className="strip mt-8">
          <div><span>Receitas</span><b>{money(cur.income)}</b><small>no mês</small></div>
          <div><span>Despesas</span><b>{money(cur.expense)}</b><small>{money(cur.openExpense)} em aberto</small></div>
          <div><span>Meta de guardar</span><b>{money(cur.target)}</b><small>{cur.targetPct}% da renda, faltam {money(cur.remaining)}</small></div>
          <div><span>Pode gastar ainda</span><b>{money(safe.limit)}</b><small>sem tocar na meta</small></div>
        </div>
      </section>

      <Panel title="Rota dos próximos 12 meses" className="mb-6" action={<span className="text-sm text-muted-foreground">{selected!.fullLabel}: {money(cashByKey.get(selected!.key)?.cumulative ?? 0)}</span>}>
        <p className="mb-4 text-sm text-muted-foreground">Dinheiro acumulado no planejamento. Toque num mês para ver o que o compõe.</p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={route} onClick={(s) => { const n = Number(s?.activeTooltipIndex); if (Number.isInteger(n) && route[n]) setSel(n); }}>
              <defs><linearGradient id="rota" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--chart-1)" stopOpacity={0.35} /><stop offset="1" stopColor="var(--chart-1)" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="mes" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis stroke="var(--muted-foreground)" fontSize={12} tickFormatter={compactMoney} width={60} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v: number) => money(v)} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12 }} />
              <ReferenceLine y={0} stroke="var(--destructive)" strokeOpacity={0.5} />
              <ReferenceLine x={selected!.label} stroke="var(--primary)" strokeDasharray="3 4" />
              <Area dataKey="Acumulado" stroke="var(--chart-1)" strokeWidth={2} fill="url(#rota)" activeDot={{ r: 6 }} dot={{ r: 3, fill: "var(--chart-1)" }} animationDuration={600} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {cashNow && cashNow.overdueOpen > 0 && <p className="mt-3 text-sm text-destructive">Há {money(cashNow.overdueOpen)} em contas vencidas. Descontando, restam {money(cashNow.liquid)}.</p>}
        {next && (
          <p className="mt-3 text-sm text-muted-foreground">
            Em {next.fullLabel} estão cadastrados {money(next.income)} de receitas e {money(next.expense)} de despesas, {next.balance < 0 ? "por isso a linha desce" : "por isso a linha sobe"}. Mercado, combustível e outros gastos do dia a dia só entram quando acontecem.
          </p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">É planejamento, não saldo de banco: soma o que foi cadastrado desde o primeiro mês.</p>
      </Panel>

      <Panel title={`Envelopes de ${selected!.fullLabel}`} className="mb-6">
        <EnvelopeList month={selected!} />
      </Panel>
      <Panel title="Quanto da renda vai para cada envelope" className="mb-6">
        <EnvelopeConfig month={cur} />
      </Panel>

      <Panel title="Receitas e despesas mês a mês" className="mb-6">
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="mes" stroke="var(--muted-foreground)" fontSize={12} />
              <YAxis stroke="var(--muted-foreground)" fontSize={12} tickFormatter={compactMoney} width={60} />
              <Tooltip formatter={(v: number) => money(v)} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12 }} />
              <Legend />
              <Bar dataKey="Receitas" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Despesas" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="overflow-x-auto mt-4">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="text-muted-foreground text-left">
              <tr><th className="py-2">Mês</th><th className="text-right">Receitas</th><th className="text-right">Despesas</th><th className="text-right">Pagas</th><th className="text-right">Em aberto</th><th className="text-right">Pendentes</th><th className="text-right">Invest.</th><th className="text-right">Saldo</th><th className="text-right">Após meta</th><th className="text-right" title="Saldo de caixa acumulado desde o início do planejamento">Caixa acum.</th><th className="text-right" title="Caixa acumulado menos contas vencidas em aberto">Disponível</th></tr>
            </thead>
            <tbody>
              {months.map((m, idx) => (
                <tr key={m.key} onClick={() => setSel(idx)} className={`border-t border-border cursor-pointer hover:bg-muted/40 ${idx === sel ? "bg-muted/60" : ""}`}>
                  <td className="py-2 font-semibold">{m.fullLabel}</td>
                  <td className="text-right">{money(m.income)}</td>
                  <td className="text-right">{money(m.expense)}</td>
                  <td className="text-right text-good">{money(m.paidExpense)}</td>
                  <td className="text-right">{money(m.openExpense)}</td>
                  <td className="text-right">{m.pendingCount}</td>
                  <td className="text-right">{money(m.investment)}</td>
                  <td className={`text-right font-bold ${statusText(m.status)}`}>{money(m.balance)}</td>
                  <td className={`text-right ${m.balanceAfterTarget < 0 ? "text-destructive" : ""}`}>{money(m.balanceAfterTarget)}</td>
                  <td className={`text-right ${(cashByKey.get(m.key)?.cumulative ?? 0) < 0 ? "text-destructive" : ""}`}>{money(cashByKey.get(m.key)?.cumulative ?? 0)}</td>
                  <td className={`text-right font-bold ${(cashByKey.get(m.key)?.liquid ?? 0) < 0 ? "text-destructive" : "text-good"}`}>{money(cashByKey.get(m.key)?.liquid ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {selected && (
        <Panel title={`Composição de ${selected.fullLabel}`} className="mb-6"
          action={<span className="text-xs text-muted-foreground">Escolha outro mês no gráfico ou na tabela</span>}>
          <MonthDetail month={selected} />
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={`Orçado e realizado em ${cur.fullLabel}`}>
          {budget.length === 0 ? (
            <Empty>Cadastre despesas fixas e lançamentos em Lançar.</Empty>
          ) : (
            <div className="space-y-4">
              <div className="flex justify-between text-sm"><span className="text-muted-foreground">Total</span><span className="font-bold">{money(totalActual)} de {money(totalPlanned)}</span></div>
              {budget.map((b) => {
                const pct = b.planned > 0 ? (b.actual / b.planned) * 100 : b.actual > 0 ? 100 : 0;
                const over = b.actual > b.planned;
                return (
                  <div key={b.name}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-semibold">{b.name}</span>
                      <span className={over ? "text-destructive font-bold" : "text-muted-foreground"}>{money(b.actual)} / {money(b.planned)}</span>
                    </div>
                    <ProgressBar value={pct} tone={over ? "destructive" : pct > 80 ? "warn" : "primary"} />
                  </div>
                );
              })}
              <p className="text-xs text-muted-foreground">Orçado = despesas fixas + parcelas do mês. Realizado = lançamentos avulsos do mês.</p>
            </div>
          )}
        </Panel>

        <Panel title="Parcelas que terminam nos próximos 12 meses">
          {endings.length === 0 ? (
            <Empty>Nenhum parcelamento termina neste período.</Empty>
          ) : (
            <ul className="space-y-3">
              {endings.map((e, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <div><p className="font-semibold">{e.label}</p><p className="text-xs text-muted-foreground">última parcela em {e.month}</p></div>
                  <p className="font-display text-primary">+{money(e.amount)}/mês</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

