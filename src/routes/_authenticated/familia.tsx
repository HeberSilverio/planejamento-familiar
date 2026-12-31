import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageHeader, Panel, Stat } from "@/components/app/ui";
import { CrudSection, type Field } from "@/components/app/CrudSection";
import { FamilyAccess } from "@/components/app/FamilyAccess";
import { MonthIncome } from "@/components/app/MonthIncome";
import { useFinance } from "@/lib/data/useFinance";
import { useTable } from "@/lib/data/tables";
import { useOptions } from "@/lib/data/options";
import { money, dateBR } from "@/lib/format";
import { currentMonthIndex, incomeAmountInMonth, eligibleIncome, monthIndexOf, monthKey, monthLabel } from "@/lib/finance/engine";
import type { Income as IncomeRow } from "@/lib/finance/types";

export const Route = createFileRoute("/_authenticated/familia")({
  validateSearch: (s: Record<string, unknown>): { mes?: string } => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(s["mes"])) ? { mes: String(s["mes"]) } : {}),
  head: () => ({
    meta: [
      { title: "Família — Discovery" },
      { name: "description", content: "Cadastre os membros da família e suas fontes de renda." },
      { property: "og:title", content: "Família — Discovery" },
      { property: "og:description", content: "Cadastre os membros da família e suas fontes de renda." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

type Member = { id: string; name: string; birth_year: number | null; role: string | null; in_budget: boolean };
type Income = IncomeRow;
const FREQ: Record<string, string> = { monthly: "mensal", weekly: "semanal", biweekly: "quinzenal", annual: "anual" };

function Page() {
  const { members, memberOpts, name } = useOptions();
  const incomes = useTable<Income>("income_sources").data ?? [];
  const mi = currentMonthIndex();
  const { mes } = Route.useSearch();
  const navigate = useNavigate();
  const { data, isLoading } = useFinance();
  const total = eligibleIncome(incomes, mi);
  const next = eligibleIncome(incomes, mi + 1);
  const byMember = (id: string) => eligibleIncome(incomes.filter((i) => i.member_id === id), mi);

  const incomeFields: Field[] = [
    { name: "name", label: "Descrição (ex.: salário)", type: "text", required: true },
    { name: "amount", label: "Valor por recebimento (R$)", type: "money", required: true, min: 0 },
    { name: "frequency", label: "Frequência", type: "select", required: true, default: "monthly", options: Object.entries(FREQ).map(([value, label]) => ({ value, label })) },
    { name: "pay_day", label: "Dia previsto de recebimento", type: "int", min: 1 },
    { name: "member_id", label: "Membro", type: "select", options: memberOpts },
    { name: "start_date", label: "Início", type: "date", required: true, default: new Date().toISOString().slice(0, 10) },
    { name: "end_date", label: "Término (opcional)", type: "date" },
    { name: "in_budget", label: "Entra no orçamento", type: "bool", default: true },
    { name: "active", label: "Ativa", type: "bool", default: true },
  ];

  return (
    <>
      <PageHeader title="Família" />
      <Panel className="mb-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Stat label="Membros" value={members.length} />
          <Stat label={`Fontes de renda · ${monthLabel(mi, true)}`} value={money(total)} tone="primary" />
          <Stat label={`Fontes de renda · ${monthLabel(mi + 1, true)}`} value={money(next)} />
          {members.slice(0, 1).map((m) => (
            <Stat key={m.id} label={`Renda de ${m.name} (mês atual)`} value={money(byMember(m.id))} />
          ))}
        </div>
      </Panel>
      {!isLoading && <MonthIncome data={data} mi={mes ? monthIndexOf(`${mes}-01`) : mi} sourceFields={incomeFields} memberOpts={memberOpts}
        onMonth={(m) => void navigate({ to: "/familia", search: { mes: monthKey(m) }, replace: true, resetScroll: false })} />}
      <div className="grid gap-6 lg:grid-cols-2">
        <CrudSection<Member>
          table="family_members"
          title="Membros"
          addLabel="Novo membro"
          invalidate={["income_sources"]}
          fields={[
            { name: "name", label: "Nome", type: "text", required: true },
            { name: "role", label: "Papel (ex.: pai, mãe, filho)", type: "text" },
            { name: "birth_year", label: "Ano de nascimento", type: "int", min: 1900 },
            { name: "in_budget", label: "Entra no orçamento", type: "bool", default: true },
          ]}
          render={(m) => (
            <div>
              <p className="font-semibold">{m.name}</p>
              <p className="text-xs text-muted-foreground">
                {[m.role, m.birth_year].filter(Boolean).join(" · ") || "—"}
                {!m.in_budget && " · fora do orçamento"}
              </p>
            </div>
          )}
        />
        <CrudSection<Income>
          table="income_sources"
          title="Fontes de renda"
          addLabel="Nova renda"
          fields={incomeFields}
          render={(i) => (
            <div className="flex justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold truncate">{i.name}</p>
                <p className="text-xs text-muted-foreground">
                  {name(members, i.member_id) ?? "Sem membro"} · desde {dateBR(i.start_date)}
                  {i.end_date && ` até ${dateBR(i.end_date)}`} · {FREQ[i.frequency] ?? i.frequency}
                  {!i.in_budget && " · fora do orçamento"}
                  {!i.active && " · inativa"}
                  {i.in_budget && i.active && incomeAmountInMonth(i, mi) === 0 && " · não recebe neste mês"}
                </p>
              </div>
              <p className="font-display text-primary">{money(i.amount)}</p>
            </div>
          )}
        />
        <FamilyAccess />
      </div>
    </>
  );
}
