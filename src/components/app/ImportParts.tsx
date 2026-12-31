import { useMemo, useState } from "react";
import { NewCategory } from "@/components/app/NewCategory";
import { useTable, useTableMutations } from "@/lib/data/tables";
import type { Category, Transaction } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";
import { isVague } from "@/lib/setup";
import { answered, type Choice, type ReviewRow } from "@/lib/statement/classify";

export type Choices = Record<string, Choice | null>;
export type OptionGroup = { label?: string; options: { label: string; choice: Choice }[] };

export const short = (d: string) => dateBR(d).slice(0, 5);
export const expense = (category: string | null): Choice => ({ do: "expense", category });
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Categorias que podem ser escolhidas, da mais usada para a menos usada. Nunca "Outros". */
export function useUsefulCategories() {
  const categories = useTable<Category>("categories").data;
  const transactions = useTable<Transaction>("transactions", "date").data;
  return useMemo(() => {
    const uses = new Map<string, number>();
    for (const t of transactions ?? []) if (t.category_id) uses.set(t.category_id, (uses.get(t.category_id) ?? 0) + 1);
    return (categories ?? []).filter((c) => c.kind === "expense" && !isVague(c.name)).sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
  }, [categories, transactions]);
}

const NEW = "nova";

/** Escolha do que a linha é. Gasto sem categoria aparece como pendente, e dá para criar a categoria ali mesmo. */
export function ChoiceSelect({ value, groups, onChange, label }: { value: Choice; groups: OptionGroup[]; onChange: (c: Choice) => void; label: string }) {
  const [creating, setCreating] = useState(false);
  if (creating) return <NewCategory startOpen onClose={() => setCreating(false)} onCreated={(id) => onChange(expense(id))} />;
  const pending = !answered(value);
  const sells = groups.some((g) => g.options.some((o) => o.choice.do === "expense")) || pending;
  return (
    <select className="pick" data-pending={pending} aria-label={label} value={pending ? "" : JSON.stringify(value)}
      onChange={(e) => (e.target.value === NEW ? setCreating(true) : onChange(JSON.parse(e.target.value) as Choice))}>
      {pending && <option value="" disabled>Escolha a categoria…</option>}
      {groups.filter((g) => g.options.length).map((g) => (
        <optgroup key={g.label ?? ""} label={g.label ?? "Categoria"}>{g.options.map((o) => <option key={`${o.label}${JSON.stringify(o.choice)}`} value={JSON.stringify(o.choice)}>{o.label}</option>)}</optgroup>
      ))}
      {sells && <option value={NEW}>+ Nova categoria…</option>}
    </select>
  );
}

/** Perguntas. Linhas do mesmo lugar viram uma pergunta só. */
export function AskList({ rows, choices, onChoose }: { rows: ReviewRow[]; choices: Choices; onChoose: (keys: string[], c: Choice) => void }) {
  const groups = new Map<string, ReviewRow[]>();
  for (const r of rows) {
    const k = r.question?.category ? `${r.question.text}|${r.merchantKey}|${r.installment ? r.key : ""}` : r.key;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  if (!rows.length) return null;
  const left = [...groups.values()].filter((g) => !answered(choices[g[0]!.key])).length;
  return (
    <section className="mt-11">
      <h3 className="font-display text-2xl">{left ? `Preciso de você em ${left}` : <><span className="text-good">✓</span> Suas respostas</>}</h3>
      <p className="text-sm text-muted-foreground">A resposta vale para as próximas faturas e extratos.</p>
      {[...groups.values()].map((g) => <AskCard key={g[0]!.key} rows={g} choice={choices[g[0]!.key] ?? null} onChoose={(c) => onChoose(g.map((r) => r.key), c)} />)}
    </section>
  );
}

function AskCard({ rows, choice, onChoose }: { rows: ReviewRow[]; choice: Choice | null; onChoose: (c: Choice) => void }) {
  const categories = useUsefulCategories();
  const { insert } = useTableMutations("categories");
  const row = rows[0]!;
  const { text, options, suggest } = row.question!;
  const total = rows.reduce((s, r) => s + r.line.amount, 0);
  const picking = row.question!.category || (choice?.do === "expense" && !options.some((o) => JSON.stringify(o.choice) === JSON.stringify(choice) && choice.category));
  const picked = choice?.do === "expense" ? choice.category : null;
  const top = categories.slice(0, 5);
  const shown = !picked || top.some((c) => c.id === picked) ? top : [...top, ...categories.filter((c) => c.id === picked)];
  const create = async () => {
    try { onChoose(expense(((await insert.mutateAsync({ name: suggest, kind: "expense" })) as { id: string }).id)); } catch { /* o aviso de erro já apareceu */ }
  };
  return (
    <div className="ask mt-3">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
        <span className="w-11 text-sm text-muted-foreground">{short(row.line.date)}</span>
        <span className="min-w-28 flex-1">{row.title}<small className="block text-xs text-muted-foreground">{row.line.description}{row.installment && `, parcela ${row.installment.number} de ${row.installment.total}`}{rows.length > 1 && `, ${rows.length} vezes neste arquivo`}</small></span>
        <span className={`font-display whitespace-nowrap text-lg ${total > 0 ? "text-good" : ""}`}>{total > 0 && "+"}{money(Math.abs(total))}</span>
      </div>
      <p className="mb-2.5 mt-3">{text}</p>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`${text} ${row.title}`}>
        {options.map((o) => <button key={o.label} type="button" className="chip press" aria-pressed={JSON.stringify(o.choice) === JSON.stringify(choice)} onClick={() => onChoose(o.choice)}>{o.label}</button>)}
        {picking && <>
          {suggest && !categories.some((c) => c.name === suggest) && <button type="button" className="chip press !border-primary !text-foreground" disabled={insert.isPending} onClick={() => void create()}>Criar “{suggest}” e usar</button>}
          {shown.map((c) => <button key={c.id} type="button" className="chip press" aria-pressed={c.id === picked} onClick={() => onChoose(expense(c.id))}>{c.name}</button>)}
          {categories.length > shown.length && (
            <select className="pick" aria-label={`Outra categoria para ${row.title}`} value="" onChange={(e) => onChoose(expense(e.target.value))}>
              <option value="" disabled>Ver todas…</option>
              {[...categories].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <NewCategory onCreated={(id) => onChoose(expense(id))} />
        </>}
      </div>
    </div>
  );
}

/** O que não será gravado, e por quê. */
export function LeftOut({ duplicates, skipped }: { duplicates: { date: string; description: string; amount: number }[]; skipped: ReviewRow[] }) {
  const count = duplicates.length + skipped.length;
  if (!count) return null;
  return (
    <details className="mt-11 text-sm">
      <summary className="cursor-pointer text-muted-foreground">{plural(count, "fica", "ficam")} de fora</summary>
      <ul className="opacity-70">
        {duplicates.map((l, i) => <li key={`d${i}`} className="line"><span className="w-11">{short(l.date)}</span><span className="grow">{l.description}<small>Já importado antes.</small></span>{money(Math.abs(l.amount))}</li>)}
        {skipped.map((r) => <li key={r.key} className="line"><span className="w-11">{short(r.line.date)}</span><span className="grow">{r.line.description}<small>{r.message}</small></span>{money(Math.abs(r.line.amount))}</li>)}
      </ul>
    </details>
  );
}
