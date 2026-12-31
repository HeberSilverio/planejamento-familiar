import { useState } from "react";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useTable, useTableMutations } from "@/lib/data/tables";
import type { Category } from "@/lib/finance/types";
import { VAGUE_MESSAGE, isVague } from "@/lib/setup";
import { normalize } from "@/lib/statement/parse";

type Props = { startOpen?: boolean; onClose?: () => void };

/** Botão que vira campo de nome. Não aceita nomes vagos, como "Outros". */
export function NewCategoryName({ onName, startOpen = false, onClose, busy = false, allowVague = false }: Props & { onName: (name: string) => void | Promise<void>; busy?: boolean; allowVague?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [name, setName] = useState("");
  const close = () => { setOpen(false); setName(""); onClose?.(); };
  const vague = !allowVague && isVague(name);

  async function create() {
    const clean = name.trim();
    if (!clean || vague || busy) return;
    try { await onName(clean); close(); } catch { /* o aviso de erro já apareceu */ }
  }

  if (!open) return <button type="button" className="chip press inline-flex items-center gap-1 !text-primary" onClick={() => setOpen(true)}><Plus className="size-3.5" /> Nova categoria</button>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input autoFocus className="h-9 w-52" maxLength={60} aria-label="Nome da nova categoria" placeholder="Ex.: Contabilidade" value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void create(); } if (e.key === "Escape") { e.stopPropagation(); close(); } }} />
      <button type="button" className="chip press" aria-pressed="true" disabled={!name.trim() || vague || busy} onClick={() => void create()}>Criar</button>
      <button type="button" className="chip press" onClick={close}>Cancelar</button>
      {vague && <p className="w-full text-xs text-warn" role="alert">! {VAGUE_MESSAGE}</p>}
    </div>
  );
}

/** Cria uma categoria no lugar onde ela é escolhida. Nome repetido só seleciona a que já existe. */
export function NewCategory({ kind = "expense", onCreated, ...rest }: Props & { kind?: "expense" | "income"; onCreated?: (id: string) => void }) {
  const categories = useTable<Category>("categories").data ?? [];
  const { insert } = useTableMutations("categories");
  return <NewCategoryName {...rest} busy={insert.isPending} allowVague={kind === "income"} onName={async (name) => {
    const old = categories.find((c) => c.kind === kind && normalize(c.name) === normalize(name));
    onCreated?.(old?.id ?? ((await insert.mutateAsync({ name, kind })) as { id: string }).id);
  }} />;
}
