import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Plus } from "lucide-react";
import { NewCategoryName } from "@/components/app/NewCategory";
import { Button } from "@/components/ui/button";
import { saveEnvelopes } from "@/lib/data/setup";
import { calculateMonthlyBalance, currentMonthIndex } from "@/lib/finance/engine";
import type { Category, FinanceData } from "@/lib/finance/types";
import { money } from "@/lib/format";
import { CATALOG, isVague, suggestLimits } from "@/lib/setup";
import { normalize } from "@/lib/statement/parse";

type Row = { id?: string | undefined; name: string; hint: string; fixed: number; limit: number };

const cents = (v: number) => Math.round(v * 100) / 100;
const hintOf = (name: string) => CATALOG.find((c) => normalize(c.name) === normalize(name))?.hint ?? "";

function start(categories: Category[], fixed: Map<string, number>, income: number, budget: number) {
  const mine = categories.filter((c) => c.kind === "expense" && !(isVague(c.name) && !fixed.get(c.id)));
  const isEssential = (name: string) => CATALOG.some((k) => k.essential && normalize(k.name) === normalize(name));
  const decided = mine.some((c) => Number(c.envelope_pct) > 0);
  const inUse = mine.filter((c) => fixed.get(c.id) || (decided ? Number(c.envelope_pct) > 0 : isEssential(c.name) || !hintOf(c.name)));
  const rows = inUse.map((c) => ({ id: c.id, name: c.name, hint: hintOf(c.name) || "Você criou esta categoria", fixed: cents(fixed.get(c.id) ?? 0), limit: 0, pct: Number(c.envelope_pct) }));
  const limits = suggestLimits(income, budget, rows);
  return rows.map(({ pct, ...r }, i): Row => ({ ...r, limit: decided ? Math.max(r.fixed, cents((income * pct) / 100)) : limits[i]! }));
}

/** Divide a renda do mês em envelopes. Já começa pelos essenciais, com espaço para as contas fixas. */
export function EnvelopeStep({ data, categories, back, next }: { data: FinanceData; categories: Category[]; back: () => void; next: () => Promise<void> }) {
  const qc = useQueryClient();
  const mi = currentMonthIndex();
  const month = calculateMonthlyBalance(data, mi, [], mi);
  const { income, target } = month;
  const fixedBy = new Map<string, number>();
  let loose = 0;
  for (const i of month.items) {
    if (i.group !== "expense" || i.source === "transaction") continue;
    if (i.categoryId) fixedBy.set(i.categoryId, (fixedBy.get(i.categoryId) ?? 0) + i.amount);
    else loose += i.amount;
  }
  const budget = Math.max(0, cents(income - target - loose));
  const [rows, setRows] = useState<Row[]>(() => start(categories, fixedBy, income, budget));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const total = cents(rows.reduce((s, r) => s + r.limit, 0));
  const left = cents(budget - total);
  const floor = cents(rows.reduce((s, r) => s + r.fixed, 0) + loose);
  // Passar da meta de guardar é um aviso; passar da renda trava, a não ser que as contas fixas já passem sozinhas.
  const over = cents(total + loose - Math.max(income, floor));
  const max = Math.ceil(Math.max(budget * 0.6, ...rows.map((r) => Math.max(r.limit, r.fixed * 1.5)), 500) / 100) * 100;
  const has = (name: string) => rows.some((r) => normalize(r.name) === normalize(name));
  const owned = categories.filter((c) => c.kind === "expense" && !isVague(c.name));
  const more = [...CATALOG.map((c) => c.name as string), ...owned.map((c) => c.name).filter((n) => !hintOf(n))].filter((n) => !has(n));

  const add = (name: string, limit: number) => {
    if (has(name)) return;
    const old = owned.find((c) => normalize(c.name) === normalize(name));
    setRows((r) => [...r, { id: old?.id, name: old?.name ?? name, hint: hintOf(name) || "Você criou esta categoria", fixed: 0, limit }]);
  };
  const save = async () => {
    setBusy(true); setError("");
    try {
      if (income > 0) await saveEnvelopes(income, rows, categories);
      await qc.invalidateQueries({ queryKey: ["categories"] });
      await next();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-44 sm:pb-24">
      <h1 className="font-display text-4xl sm:text-5xl font-extralight">Quanto vai para cada coisa?</h1>
      <p className="mt-3 max-w-lg text-muted-foreground">Cada envelope é um limite do mês. Já começamos pelos essenciais, com espaço para suas contas fixas. Ajuste, tire o que não usa e inclua o que faltar.</p>
      <div className="strip strip-3 mt-7 mb-2">
        <div><span>Entra no mês</span><b>{money(income)}</b></div>
        <div><span>Para guardar, {month.targetPct}%</span><b>{money(target)}</b></div>
        <div><span>Para os envelopes</span><b>{money(budget)}</b>{loose > 0 && <small>já sem {money(loose)} de dívidas e contas sem categoria</small>}</div>
      </div>

      {income <= 0 ? <p className="ask mt-6">Nenhuma renda cai neste mês, então ainda não dá para dividir. Siga em frente e defina os envelopes em Plano quando ela começar.</p> : <>
        <ul>{rows.map((r, i) => (
          <li key={r.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-border py-4">
            <label htmlFor={`e${i}`}>{r.name}<small className="block text-xs text-muted-foreground">{r.hint}</small></label>
            <div className="text-right font-display text-xl font-light">{money(r.limit)}<small className="block font-sans text-xs font-normal text-muted-foreground">{Math.round((r.limit / income) * 100)}% da renda</small></div>
            <div className="col-span-2 flex items-center gap-3.5">
              <input id={`e${i}`} type="range" className="min-w-0 flex-1" min={r.fixed} max={max} step={10} value={r.limit} aria-valuetext={money(r.limit)}
                onChange={(e) => { const limit = Number(e.target.value); setRows((s) => s.map((x) => (x.name === r.name ? { ...x, limit } : x))); }} />
              {!r.fixed && <button type="button" className="p-1 text-sm text-muted-foreground" aria-label={`Tirar ${r.name}`} onClick={() => setRows((s) => s.filter((x) => x.name !== r.name))}>Tirar</button>}
            </div>
            {r.fixed > 0 && <small className="col-span-2 text-xs text-muted-foreground">Suas contas fixas aqui somam {money(r.fixed)}, por isso não vai abaixo disso.</small>}
          </li>
        ))}</ul>
        <p className="mb-2.5 mt-8 text-sm font-medium">Sua família também gasta com</p>
        <div className="flex flex-wrap items-center gap-2">
          {more.map((n) => <button key={n} type="button" className="chip press inline-flex items-center gap-1" title={hintOf(n)} onClick={() => add(n, Math.max(0, Math.min(150, Math.floor(left / 10) * 10)))}><Plus className="size-3.5" /> {n}</button>)}
          <NewCategoryName onName={(n) => add(n, 0)} />
        </div>
        <p className="mt-3.5 text-sm text-muted-foreground">Não existe envelope “Outros”: cada gasto tem um nome, para você saber para onde o dinheiro foi.</p>
      </>}

      <div className="confirm !left-0">
        <p aria-live="polite">{error ? <span className="text-destructive">{error}</span> : income <= 0 ? null
          : over > 0 ? <span className="text-destructive">✕ Passou {money(over)} da renda</span>
          : left < 0 ? <span className="text-warn">! {floor > income ? "As contas fixas já passam da renda." : `Vão faltar ${money(-left)} para a meta de guardar.`}</span>
          : left === 0 ? <span className="text-good">✓ Toda a renda tem destino</span> : <>Falta dar destino a <b>{money(left)}</b></>}</p>
        <Button type="button" variant="ghost" onClick={back}>Voltar</Button>
        <Button type="button" size="lg" disabled={busy || over > 0} onClick={() => void save()}>Continuar</Button>
      </div>
    </div>
  );
}
