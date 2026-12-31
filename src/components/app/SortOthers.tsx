import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ChoiceSelect, expense, plural, useUsefulCategories } from "@/components/app/ImportParts";
import { Drawer } from "@/components/app/Drawer";
import { Button } from "@/components/ui/button";
import { useTable, useTableMutations } from "@/lib/data/tables";
import type { Category, Commitment, Recurring, Transaction } from "@/lib/finance/types";
import { money } from "@/lib/format";
import { isVague } from "@/lib/setup";
import { normalize } from "@/lib/statement/parse";

type Item = { table: "transactions" | "recurring_transactions" | "commitments"; id: string };
type Group = { name: string; total: number; items: Item[] };

/** Gastos em "Outros" ou sem categoria: a família dá um nome a cada um. Nada muda sem escolha. */
export function SortOthers() {
  const categories = useTable<Category>("categories").data ?? [];
  const transactions = useTable<Transaction>("transactions", "date").data ?? [];
  const recurring = useTable<Recurring>("recurring_transactions").data ?? [];
  const commitments = useTable<Commitment>("commitments").data ?? [];
  const useful = useUsefulCategories();
  const qc = useQueryClient();
  const tables = { transactions: useTableMutations("transactions"), recurring_transactions: useTableMutations("recurring_transactions"), commitments: useTableMutations("commitments") };
  const { remove } = useTableMutations("categories");
  const [open, setOpen] = useState(false);

  const vague = categories.filter((c) => c.kind === "expense" && isVague(c.name));
  const loose = (id: string | null) => !id || vague.some((c) => c.id === id);
  const groups = new Map<string, Group>();
  const put = (table: Item["table"], id: string, name: string, amount: number) => {
    const key = `${table === "transactions" ? "" : table}${normalize(name)}`;
    const g = groups.get(key) ?? { name, total: 0, items: [] };
    groups.set(key, { ...g, total: g.total + Number(amount), items: [...g.items, { table, id }] });
  };
  for (const r of recurring) if (r.kind === "expense" && loose(r.category_id)) put("recurring_transactions", r.id, r.name, r.amount);
  for (const c of commitments) if (loose(c.category_id)) put("commitments", c.id, c.name, c.installment_amount);
  for (const t of transactions) if (t.kind === "expense" && loose(t.category_id)) put("transactions", t.id, t.description, t.amount);
  const list = [...groups.values()].sort((a, b) => b.total - a.total);
  if (!list.length && !vague.length) return null;

  const move = async (g: Group, category: string) => {
    try {
      await Promise.all(g.items.map((i) => tables[i.table].update.mutateAsync({ id: i.id, values: { category_id: category } })));
      await qc.invalidateQueries({ queryKey: ["categories"] });
      toast.success(`${g.name}: categoria salva`);
    } catch { /* o aviso de erro já apareceu */ }
  };
  const names = vague.map((c) => `“${c.name}”`).join(" e ");

  return (
    <div className="ask mb-6 flex flex-wrap items-center gap-3">
      <p className="min-w-52 flex-1">{list.length ? <>{plural(list.length, "gasto está", "gastos estão")} {vague.length ? `em ${names} ou ` : ""}sem categoria.<small className="block text-muted-foreground">Dê um nome a cada um para saber para onde o dinheiro foi.</small></>
        : <>{names} está sem nenhum gasto.<small className="block text-muted-foreground">Você já pode excluir.</small></>}</p>
      {list.length ? <Button variant="outline" onClick={() => setOpen(true)}>Escolher categorias</Button>
        : <Button variant="outline" disabled={remove.isPending} onClick={() => { if (confirm(`Excluir ${names}?`)) vague.forEach((c) => remove.mutate(c.id)); }}>Excluir {names}</Button>}
      <Drawer open={open} onOpenChange={setOpen} title="Para onde foi?">
        {list.length ? <ul>{list.map((g) => (
          <li key={`${g.name}${g.items[0]!.id}`} className="line">
            <span className="grow">{g.name}<small>{money(g.total)}{g.items.length > 1 && ` em ${g.items.length} vezes`}{g.items[0]!.table !== "transactions" && ", todo mês"}</small></span>
            <ChoiceSelect label={`Categoria de ${g.name}`} value={expense(null)} groups={[{ options: useful.map((c) => ({ label: c.name, choice: expense(c.id) })) }]}
              onChange={(c) => { if (c.do === "expense" && c.category) void move(g, c.category); }} />
          </li>
        ))}</ul> : <p><span className="text-good">✓</span> Todos os gastos têm categoria.</p>}
      </Drawer>
    </div>
  );
}
