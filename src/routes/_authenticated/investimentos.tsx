import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/ui";
import { CrudSection } from "@/components/app/CrudSection";
import { currentMonthIndex, monthIndexToDate } from "@/lib/finance/engine";
import type { Investment } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/investimentos")({
  head: () => ({ meta: [{ title: "Investimentos — Discovery" }] }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Investimentos" />
      <p className="mb-6 max-w-xl text-muted-foreground">O que a família guarda todo mês. Os aportes marcados como parte da meta fazem a nave avançar na Missão.</p>
      <CrudSection<Investment>
        table="investments"
        title="Aportes mensais"
        addLabel="Novo aporte"
        fields={[
          { name: "name", label: "Nome (ex.: Tesouro, reserva)", type: "text", required: true },
          { name: "monthly_contribution", label: "Aporte por mês (R$)", type: "money", required: true, default: 0 },
          { name: "current_balance", label: "Já guardado (R$)", type: "money", required: true, default: 0 },
          { name: "counts_toward_goal", label: "Conta para a meta do mês", type: "bool", default: true },
          { name: "start_date", label: "Início", type: "date", required: true, default: monthIndexToDate(currentMonthIndex()) },
          { name: "end_date", label: "Término (opcional)", type: "date" },
        ]}
        render={(i) => (
          <div className="flex justify-between gap-3">
            <p>{i.name}<span className="block text-xs text-muted-foreground">desde {dateBR(i.start_date)} · guardado {money(i.current_balance)}{!i.counts_toward_goal && " · fora da meta"}</span></p>
            <p className="font-display text-lg">{money(i.monthly_contribution)}<span className="text-xs text-muted-foreground">/mês</span></p>
          </div>
        )}
      />
    </>
  );
}
