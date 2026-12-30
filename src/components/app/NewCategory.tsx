import { useState } from "react";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useTable, useTableMutations } from "@/lib/data/tables";
import type { Category } from "@/lib/finance/types";
import { normalize } from "@/lib/statement/parse";

/** Cria uma categoria no lugar onde ela é escolhida. Nome repetido só seleciona a que já existe. */
export function NewCategory({ kind = "expense", onCreated }: { kind?: "expense" | "income"; onCreated?: (id: string) => void }) {
  const categories = useTable<Category>("categories").data ?? [];
  const { insert } = useTableMutations("categories");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const close = () => { setOpen(false); setName(""); };

  async function create() {
    const clean = name.trim();
    if (!clean || insert.isPending) return;
    const old = categories.find((c) => c.kind === kind && normalize(c.name) === normalize(clean));
    try {
      const id = old?.id ?? ((await insert.mutateAsync({ name: clean, kind })) as { id: string }).id;
      close();
      onCreated?.(id);
    } catch { /* o aviso de erro já apareceu */ }
  }

  if (!open) return <button type="button" className="chip press inline-flex items-center gap-1 !text-primary" onClick={() => setOpen(true)}><Plus className="size-3.5" /> Nova categoria</button>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input autoFocus className="h-9 w-52" maxLength={60} aria-label="Nome da nova categoria" placeholder="Ex.: Contabilidade" value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void create(); } if (e.key === "Escape") { e.stopPropagation(); close(); } }} />
      <button type="button" className="chip press" aria-pressed="true" disabled={!name.trim() || insert.isPending} onClick={() => void create()}>Criar</button>
      <button type="button" className="chip press" onClick={close}>Cancelar</button>
    </div>
  );
}
