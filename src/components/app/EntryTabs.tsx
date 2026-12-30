import { useNavigate } from "@tanstack/react-router";
import { Segmented } from "./Segmented";

const TABS = [
  { value: "lancamentos", label: "Lançamentos" },
  { value: "fixas", label: "Fixas e parcelas" },
  { value: "faturas", label: "Cartões e faturas" },
  { value: "contas", label: "Contas" },
  { value: "dividas", label: "Dívidas" },
] as const;

/** Abas de "Lançar". Dívidas tem rota própria e aparece aqui como mais uma aba. */
export function EntryTabs({ value }: { value: string }) {
  const navigate = useNavigate();
  return (
    <div className="mb-8">
      <Segmented label="O que mostrar" options={TABS} value={value}
        onChange={(v) => (v === "dividas" ? navigate({ to: "/dividas" }) : navigate({ to: "/financeiro", search: v === "lancamentos" ? {} : { aba: v } }))} />
    </div>
  );
}
