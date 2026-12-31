import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/app/ui";
import { CrudSection } from "@/components/app/CrudSection";
import { useSkyPaused } from "@/components/app/Sky";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { VAGUE_MESSAGE, isVague } from "@/lib/setup";
import type { Settings } from "@/lib/finance/types";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações — Discovery" }] }),
  component: Page,
});

const kindOpts = [{ value: "expense", label: "Despesa" }, { value: "income", label: "Receita" }];

function Page() {
  const settings = useTable<Settings>("user_settings").data?.[0];
  const [paused, setPaused] = useSkyPaused();
  return (
    <>
      <PageHeader title="Configurações" />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          {settings && <FamilyForm key={settings.id} settings={settings} />}
          <Panel title="Aparência">
            <label className="flex items-center justify-between gap-4">
              <span>Céu em movimento<span className="block text-sm text-muted-foreground">Vale só para este aparelho.</span></span>
              <Switch checked={!paused} onCheckedChange={(on) => setPaused(!on)} />
            </label>
          </Panel>
        </div>
        <div id="categorias" className="scroll-mt-24"><CrudSection<{ id: string; name: string; kind: string }>
          table="categories"
          title="Categorias"
          addLabel="Nova categoria"
          orderBy="name"
          check={(v) => (v["kind"] === "expense" && isVague(String(v["name"])) ? VAGUE_MESSAGE : null)}
          fields={[
            { name: "name", label: "Nome", type: "text", required: true },
            { name: "kind", label: "Tipo", type: "select", options: kindOpts, default: "expense", required: true },
          ]}
          render={(c) => <p>{c.name}<span className="block text-xs text-muted-foreground">{c.kind === "income" ? "Receita" : "Despesa"}</span></p>}
        /></div>
      </div>
    </>
  );
}

function FamilyForm({ settings }: { settings: Settings }) {
  const { update } = useTableMutations("user_settings");
  const [name, setName] = useState(settings.family_name);
  const [pct, setPct] = useState(String(settings.investment_target_pct));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(pct.replace(",", "."));
    if (name.trim().length < 2) return void toast.error("Dê um nome para a família");
    if (!(target >= 0 && target <= 100)) return void toast.error("A meta precisa ficar entre 0% e 100%");
    update.mutate({ id: settings.id, values: { family_name: name.trim(), investment_target_pct: target } }, { onSuccess: () => toast.success("Salvo") });
  };
  return (
    <Panel title="Família">
      <form onSubmit={save} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="family">Nome da família</Label><Input id="family" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="pct">Quanto da renda guardar por mês (%)</Label><Input id="pct" inputMode="decimal" className="w-28" value={pct} onChange={(e) => setPct(e.target.value)} />
          <p className="text-xs text-muted-foreground">É a meta que leva a nave até Marte.</p></div>
        <Button type="submit" disabled={update.isPending}>Salvar</Button>
      </form>
    </Panel>
  );
}
