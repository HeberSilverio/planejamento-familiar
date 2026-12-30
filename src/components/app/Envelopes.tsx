import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Empty, ProgressBar } from "@/components/app/ui";
import { useTable, useTableMutations } from "@/lib/data/tables";
import {
  calculateEnvelopes, suggestEnvelopes, totalEnvelopePct, type Envelope, type EnvelopeCategory, type EnvelopeLoan,
} from "@/lib/finance/engine";
import type { MonthResult } from "@/lib/finance/types";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

export function useEnvelopeCategories() {
  return useTable<EnvelopeCategory>("categories", "name").data ?? [];
}

type Loan = EnvelopeLoan & { id: string };

export function useEnvelopeLoans() {
  return useTable<Loan>("envelope_loans").data ?? [];
}

/** Cobre um envelope estourado com saldo de outro, escolhido pelo usuário. */
export function BorrowForm({ target, sources, monthKey }: { target: Envelope; sources: Envelope[]; monthKey: string }) {
  const { insert } = useTableMutations("envelope_loans");
  const [from, setFrom] = useState("");
  const [amount, setAmount] = useState("");
  const source = sources.find((s) => s.categoryId === from);
  const missing = Math.round(-target.available * 100) / 100;
  const suggested = source ? Math.min(missing, source.available) : missing;
  const value = amount === "" ? suggested : Number(amount);

  if (sources.length === 0) return <p className="text-xs text-destructive mt-1">Nenhum envelope tem saldo para cobrir.</p>;

  const borrow = () => {
    if (!source) return void toast.error("Escolha de qual envelope pegar");
    if (!(value > 0) || value > source.available) return void toast.error(`Valor deve ficar entre 0 e ${money(source.available)}`);
    insert.mutate(
      { month_key: monthKey, from_category_id: from, to_category_id: target.categoryId, amount: value },
      { onSuccess: () => { setFrom(""); setAmount(""); toast.success(`Empréstimo registrado: ${money(value)} de ${source.name}`); } },
    );
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <select
        aria-label={`Pegar emprestado para ${target.name}`}
        value={from}
        onChange={(e) => { setFrom(e.target.value); setAmount(""); }}
        className="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs"
      >
        <option value="">Pegar emprestado de...</option>
        {sources.map((s) => (
          <option key={s.categoryId} value={s.categoryId!}>{s.name} (resta {money(s.available)})</option>
        ))}
      </select>
      <Input
        type="number" min={0.01} step="0.01" aria-label="Valor do empréstimo" className="h-8 w-24"
        value={amount === "" ? String(suggested) : amount} onChange={(e) => setAmount(e.target.value)}
      />
      <Button size="sm" variant="outline" disabled={insert.isPending} onClick={borrow}>Cobrir</Button>
    </div>
  );
}

const tone = (e: Envelope) => (e.status === "estourado" ? "destructive" : e.status === "acabando" ? "warn" : "primary");
const label: Record<Envelope["status"], string> = { ok: "Disponível", acabando: "Acabando", estourado: "Estourou", sem_teto: "Sem % definido" };

export function EnvelopeList({ month, compact = false }: { month: MonthResult; compact?: boolean }) {
  const cats = useEnvelopeCategories();
  const loans = useEnvelopeLoans();
  const { remove } = useTableMutations("envelope_loans");
  const list = useMemo(() => calculateEnvelopes(month, cats, undefined, loans), [month, cats, loans]);
  const monthLoans = loans.filter((l) => l.month_key === month.key);
  const catName = (id: string) => cats.find((c) => c.id === id)?.name ?? "Envelope removido";
  const sources = list.filter((e) => e.categoryId && e.available > 0);
  const total = totalEnvelopePct(cats);
  if (total <= 0) return <Empty>Defina o % de cada categoria em Planejamento → Envelopes para dividir a renda.</Empty>;
  const alerts = list.filter((e) => e.status === "acabando" || e.status === "estourado" || e.borrowed > 0);
  const over = alerts.filter((e) => e.status === "estourado");
  const shown = compact ? [...over, ...alerts.filter((e) => !over.includes(e)), ...list.filter((e) => !alerts.includes(e))].slice(0, Math.max(6, over.length)) : list;
  const warnings = list.filter((e) => e.status === "acabando" || e.status === "estourado");
  return (
    <div className="space-y-4">
      {monthLoans.length > 0 && (
        <div className="text-sm rounded-lg bg-destructive/10 px-3 py-2">
          <p className="font-semibold text-destructive">O planejamento deste mês não está sendo respeitado.</p>
          <ul className="mt-1 space-y-1">
            {monthLoans.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3">
                <span><b>{catName(l.to_category_id)}</b> pegou {money(Number(l.amount))} de <b>{catName(l.from_category_id)}</b></span>
                <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(l.id)}>Desfazer</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <p className="text-sm rounded-lg bg-warn/15 text-warn px-3 py-2">
          Atenção: {warnings.map((e) => `${e.name} (${e.status === "estourado" ? `estourou ${money(-e.available)}` : `resta ${money(e.available)}`})`).join(" · ")}
        </p>
      )}
      <div className={cn("grid gap-4", compact ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2")}>
        {shown.map((e) => (
          <div key={e.categoryId ?? "none"} className="text-sm">
            <div className="flex justify-between gap-2">
              <span className="font-semibold truncate">{e.name} <span className="font-mono text-xs text-muted-foreground">{e.pct}%</span></span>
              <span className={cn("text-xs font-semibold", e.status === "estourado" ? "text-destructive" : e.status === "acabando" ? "text-warn" : "text-muted-foreground")}>{label[e.status]}</span>
            </div>
            <ProgressBar value={e.usedPct} tone={tone(e)} className="mt-1" />
            <div className="flex justify-between text-xs text-muted-foreground mt-1 font-mono">
              <span>{money(e.spent)} de {money(e.limit)}</span>
              <span className={e.available < 0 ? "text-destructive" : ""}>resta {money(e.available)}</span>
            </div>
            {(e.borrowed > 0 || e.lent > 0) && (
              <p className="text-xs text-muted-foreground">
                teto do mês {money(e.ceiling)}{e.borrowed > 0 && ` · recebeu ${money(e.borrowed)}`}{e.lent > 0 && ` · cedeu ${money(e.lent)}`}
              </p>
            )}
            {e.categoryId && e.status === "estourado" && (
              <BorrowForm target={e} sources={sources} monthKey={month.key} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function EnvelopeConfig({ month }: { month: MonthResult }) {
  const cats = useEnvelopeCategories().filter((c) => c.kind === "expense");
  const { update } = useTableMutations("categories");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const val = (c: EnvelopeCategory) => draft[c.id] ?? String(Number(c.envelope_pct ?? 0));
  const total = cats.reduce((s, c) => s + (Number(val(c)) || 0), 0);
  const save = async () => {
    if (total > 100) {
      toast.error("A soma dos percentuais passa de 100%.");
      return;
    }
    const changed = cats.filter((c) => draft[c.id] !== undefined && Number(draft[c.id]) !== Number(c.envelope_pct));
    for (const c of changed) await update.mutateAsync({ id: c.id, values: { envelope_pct: Number(draft[c.id]) || 0 } });
    setDraft({});
    toast.success("Envelopes salvos");
  };
  if (cats.length === 0) return <Empty>Cadastre categorias de despesa no Financeiro.</Empty>;
  return (
    <div className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
        {cats.map((c) => (
          <label key={c.id} className="flex items-center gap-3 text-sm">
            <span className="flex-1 truncate">{c.name}</span>
            <Input type="number" min={0} max={100} step="0.5" className="w-20 h-8" value={val(c)} onChange={(e) => setDraft({ ...draft, [c.id]: e.target.value })} />
            <span className="w-24 text-right font-mono text-xs text-muted-foreground">{money((month.income * (Number(val(c)) || 0)) / 100)}</span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <p className={cn("text-sm", total > 100 ? "text-destructive" : "text-muted-foreground")}>
          Total distribuído: <b>{total.toFixed(1)}%</b> de {money(month.income)} · livre {(100 - total).toFixed(1)}%
        </p>
        <Button size="sm" onClick={save} disabled={update.isPending || Object.keys(draft).length === 0}>Salvar percentuais</Button>
      </div>
    </div>
  );
}

export function EnvelopePurchaseCheck({ month }: { month: MonthResult }) {
  const cats = useEnvelopeCategories();
  const [amount, setAmount] = useState("");
  const value = Number(amount) || 0;
  const loans = useEnvelopeLoans();
  const list = useMemo(() => suggestEnvelopes(calculateEnvelopes(month, cats, undefined, loans), value), [month, cats, loans, value]);
  if (totalEnvelopePct(cats) <= 0) return <Empty>Defina os percentuais dos envelopes em Planejamento para simular.</Empty>;
  return (
    <div className="space-y-3">
      <label className="text-sm flex items-center gap-3">
        Valor pretendido (R$)
        <Input type="number" min={0} className="w-40" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {value > 0 && (
        <ul className="space-y-1 text-sm">
          {list.map((e) => (
            <li key={e.categoryId} className="flex justify-between gap-3 border-b border-border py-1.5 last:border-0">
              <span className="truncate">{e.name}</span>
              <span className="font-mono text-xs text-muted-foreground">tem {money(e.available)}</span>
              <span className={cn("font-semibold text-xs w-40 text-right", e.fits ? "text-primary" : "text-destructive")}>
                {e.fits ? `Cabe · sobra ${money(e.after)}` : `Não cabe · falta ${money(-e.after)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {value > 0 && !list.some((e) => e.fits) && <p className="text-sm text-destructive">Nenhum envelope comporta esse valor neste mês.</p>}
    </div>
  );
}
