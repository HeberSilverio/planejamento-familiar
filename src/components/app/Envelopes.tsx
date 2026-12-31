import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/app/MoneyInput";
import { Empty, Panel, ProgressBar } from "@/components/app/ui";
import { useTable, useTableMutations } from "@/lib/data/tables";
import {
  calculateEnvelopes, envelopeShare, suggestEnvelopes, totalEnvelopePct, type Envelope, type EnvelopeCategory, type EnvelopeLoan,
} from "@/lib/finance/engine";
import type { MonthResult } from "@/lib/finance/types";
import { money } from "@/lib/format";
import { limitToPct } from "@/lib/setup";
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
        className="h-8 w-full min-w-0 rounded-md border border-input bg-popover px-2 text-xs"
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
  if (total <= 0) return <Empty>Defina o % de cada categoria abaixo para dividir a renda.</Empty>;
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
              <span className="font-semibold truncate">{e.name} <span className="font-mono text-xs text-muted-foreground">{Math.round(e.pct)}%</span></span>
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

type Limit = { pct: number; text?: string; amount?: number | null };
const br = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Limite de cada envelope, em % ou em reais: mudar um atualiza o outro. O que fica salvo é o %. */
export function EnvelopeConfig({ month, className }: { month: MonthResult; className?: string }) {
  const cats = useEnvelopeCategories().filter((c) => c.kind === "expense");
  const { update } = useTableMutations("categories");
  const [draft, setDraft] = useState<Record<string, Limit>>({});
  const income = month.income;
  const of = (c: EnvelopeCategory): Limit => draft[c.id] ?? { pct: Number(c.envelope_pct ?? 0) };
  const set = (id: string, limit: Limit) => setDraft((d) => ({ ...d, [id]: limit }));
  const { total, free, over } = envelopeShare(cats.map((c) => of(c).pct));
  const reais = (pct: number) => money((income * pct) / 100);
  const changed = cats.filter((c) => draft[c.id] && draft[c.id]!.pct !== Number(c.envelope_pct ?? 0));

  const save = async () => {
    if (over) return;
    try {
      for (const c of changed) await update.mutateAsync({ id: c.id, values: { envelope_pct: of(c).pct } });
      setDraft({});
      toast.success("Envelopes salvos");
    } catch { /* A mutação já avisa o erro. O que faltou salvar continua na tela. */ }
  };

  return (
    <Panel title="Quanto da renda vai para cada envelope" className={className ?? ""} action={cats.length > 0 && (
      <p className="text-sm" data-testid="envelope-share">
        <b className={over ? "text-destructive" : ""}>{br(total)}% usados</b>
        <span className="text-muted-foreground"> · </span>
        {over ? <b className="text-destructive">passou {br(-free)}% ({reais(-free)})</b> : <span className="text-good">{br(free)}% livres ({reais(free)})</span>}
      </p>
    )}>
      {cats.length === 0 ? <Empty>Cadastre categorias de despesa em Mais → Configurações.</Empty> : <>
        <ProgressBar value={total} tone={over ? "destructive" : "primary"} className="mb-5" />
        <p className="mb-5 text-sm text-muted-foreground">Preencha em % ou em reais: um ajusta o outro, sobre a renda de {money(income)} deste mês. Se a renda mudar, o valor em reais acompanha.</p>
        <div className="grid grid-cols-1 gap-x-12 gap-y-5 md:grid-cols-2">
          {cats.map((c) => {
            const limit = of(c);
            return (
              <div key={c.id}>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm">
                  <label htmlFor={`env-${c.id}`} className="min-w-28 flex-1 break-words">{c.name}</label>
                  <span className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">R$</span>
                    <MoneyInput aria-label={`Valor de ${c.name} em reais`} className="h-9 w-28" disabled={income <= 0}
                      value={limit.amount !== undefined ? limit.amount : Math.round(income * limit.pct) / 100}
                      onChange={(v) => set(c.id, { pct: limitToPct(v ?? 0, income), amount: v })} />
                    <Input type="number" min={0} step="0.1" aria-label={`Percentual de ${c.name}`} className="ml-1.5 h-9 w-20"
                      value={limit.text ?? String(Math.round(limit.pct * 10) / 10)}
                      onChange={(e) => set(c.id, { pct: Math.max(0, Number(e.target.value) || 0), text: e.target.value })} />
                    <span className="text-muted-foreground">%</span>
                  </span>
                </div>
                <input id={`env-${c.id}`} type="range" min={0} max={100} step={1} value={limit.pct} onChange={(e) => set(c.id, { pct: Number(e.target.value) })} />
              </div>
            );
          })}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
          {over && <p className="ask mr-auto text-sm" role="alert"><strong>! Os envelopes passam de 100% da renda.</strong> Diminua {br(-free)}% ({reais(-free)}) em algum deles para salvar.</p>}
          <Button size="sm" onClick={() => void save()} disabled={over || update.isPending || changed.length === 0}>{update.isPending ? "Salvando…" : "Salvar envelopes"}</Button>
        </div>
      </>}
    </Panel>
  );
}

export function EnvelopePurchaseCheck({ month, value }: { month: MonthResult; value: number }) {
  const cats = useEnvelopeCategories();
  const loans = useEnvelopeLoans();
  const list = useMemo(() => suggestEnvelopes(calculateEnvelopes(month, cats, undefined, loans), value), [month, cats, loans, value]);
  if (totalEnvelopePct(cats) <= 0) return <p className="text-sm text-muted-foreground">Defina os envelopes em Plano para ver de onde sai.</p>;
  if (value <= 0) return <p className="text-sm text-muted-foreground">Digite um valor.</p>;
  return (
    <>
      {!list.some((e) => e.fits) && <p className="text-sm text-destructive">Nenhum envelope comporta esse valor neste mês.</p>}
      <ul className="text-sm">
        {list.slice(0, 5).map((e) => (
          <li key={e.categoryId} className="line">
            <span className="grow">{e.name}<small>tem {money(e.available)}</small></span>
            <span className={e.fits ? "text-good" : "text-destructive"}>{e.fits ? `✓ sobra ${money(e.after)}` : `✕ falta ${money(-e.after)}`}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
