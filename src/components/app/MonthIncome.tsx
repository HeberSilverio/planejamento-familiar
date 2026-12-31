import { useState } from "react";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RecordDialog, type Field } from "@/components/app/CrudSection";
import { Drawer } from "@/components/app/Drawer";
import { Empty, Panel } from "@/components/app/ui";
import { useNotNewIncome } from "@/lib/data/statement";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { calculateMonthlyBalance, incomeAmountInMonth, monthLabel } from "@/lib/finance/engine";
import type { Account, FinanceData, MonthItem, StoredLine } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";

const RECURRING_FIELDS: Field[] = [
  { name: "name", label: "Descrição", type: "text", required: true },
  { name: "amount", label: "Valor (R$)", type: "money", required: true, min: 0 },
  { name: "day_of_month", label: "Dia do recebimento", type: "int", min: 1 },
  { name: "start_date", label: "Início", type: "date", required: true },
  { name: "end_date", label: "Término (opcional)", type: "date" },
];

/** Tudo o que soma na receita do mês, seja qual for a origem. É a mesma conta da Missão. */
export function MonthIncome({ data, mi, onMonth, sourceFields, memberOpts }: {
  data: FinanceData; mi: number; onMonth: (mi: number) => void; sourceFields: Field[]; memberOpts: { value: string; label: string }[];
}) {
  const accounts = useTable<Account>("accounts").data ?? [];
  const statement = useTable<StoredLine>("statement_lines", "date").data ?? [];
  const tables = {
    income: useTableMutations("income_sources"),
    recurring: useTableMutations("recurring_transactions"),
    transaction: useTableMutations("transactions", ["statement_lines"]),
  };
  const notNew = useNotNewIncome();
  const [editing, setEditing] = useState<MonthItem | null>(null);
  const [moving, setMoving] = useState<MonthItem | null>(null);

  const month = calculateMonthlyBalance(data, mi);
  const items = month.items.filter((i) => i.group === "income");
  const fixed = items.filter((i) => i.source !== "transaction");
  const loose = items.filter((i) => i.source === "transaction");
  const kindOf = (i: MonthItem) => i.source as keyof typeof tables;
  const tx = (i: MonthItem) => data.transactions.find((t) => t.id === i.refId);
  const line = (i: MonthItem) => statement.find((l) => l.transaction_id === i.refId && l.account_id);
  const record = (i: MonthItem | null) => (!i ? null
    : i.source === "income" ? data.incomes.find((x) => x.id === i.refId)
    : i.source === "recurring" ? data.recurring.find((x) => x.id === i.refId) : tx(i)) as Record<string, unknown> | null | undefined;
  const sources = [
    ...data.incomes.filter((s) => s.in_budget && incomeAmountInMonth(s, mi) > 0).map((s) => ({ id: s.id, name: s.name, amount: Number(s.amount) })),
    ...fixed.filter((i) => i.source === "recurring").map((i) => ({ id: i.refId!, name: i.label, amount: i.amount })),
  ];
  // Mesmo valor de uma renda cadastrada: quase sempre é ela mesma, contada duas vezes.
  const twin = (i: MonthItem) => sources.find((s) => Math.abs(s.amount - i.amount) < 0.01);

  const transactionFields: Field[] = [
    { name: "description", label: "Descrição", type: "text", required: true },
    { name: "amount", label: "Valor (R$)", type: "money", required: true, min: 0 },
    { name: "date", label: "Data", type: "date", required: true },
    { name: "member_id", label: "Membro", type: "select", options: memberOpts },
  ];
  const fieldsOf = (i: MonthItem | null) => (i?.source === "income" ? sourceFields : i?.source === "recurring" ? RECURRING_FIELDS : transactionFields);

  const drop = (i: MonthItem) => {
    const account = accounts.find((a) => a.id === tx(i)?.account_id)?.name;
    const text = i.source !== "transaction" ? `Excluir "${i.label}"? Ela sai de todos os meses. Se só deixou de entrar, edite e preencha o término.`
      : `Excluir "${i.label}"?${account ? ` O valor também sai do saldo de ${account}.` : ""}`;
    if (confirm(text)) tables[kindOf(i)].remove.mutate(i.refId!);
  };
  const move = (source: string | null, done: string) => {
    const l = line(moving!);
    if (l) notNew.mutate({ line: l, source }, { onSuccess: () => { setMoving(null); toast.success(done); } });
  };

  const row = (i: MonthItem) => {
    const t = i.source === "transaction" ? tx(i) : undefined;
    const imported = t && line(i);
    const same = t && twin(i);
    const where = t?.credit_card_id ? `estorno no ${data.cards?.find((c) => c.id === t.credit_card_id)?.name ?? "cartão"}` : accounts.find((a) => a.id === t?.account_id)?.name;
    const sub = t ? [dateBR(t.date), where, imported && "veio do extrato"] : [i.source === "income" ? "Fonte de renda" : "Receita fixa", i.day && `dia ${i.day}`];
    return (
      <li key={`${i.source}-${i.refId}`} className="line">
        <span className="grow">{i.label}<small>{sub.filter(Boolean).join(" · ")}</small>
          {same && <small className="!text-warn">! Mesmo valor de {same.name}. Pode estar contando duas vezes.</small>}</span>
        <span className="font-display text-lg text-good">{money(i.amount)}</span>
        <span className="ml-auto whitespace-nowrap sm:ml-0">
          {imported && <Button size="sm" variant="outline" className="mr-1" onClick={() => setMoving(i)}><ArrowLeftRight /> Não é renda nova</Button>}
          <Button size="icon" variant="ghost" aria-label={`Editar ${i.label}`} onClick={() => setEditing(i)}><Pencil /></Button>
          <Button size="icon" variant="ghost" aria-label={`Excluir ${i.label}`} onClick={() => drop(i)}><Trash2 /></Button>
        </span>
      </li>
    );
  };
  const group = (title: string, list: MonthItem[]) => list.length > 0 && (
    <section className="mt-6">
      <h3 className="flex justify-between text-sm text-muted-foreground"><span>{title}</span><span>{money(list.reduce((s, i) => s + i.amount, 0))}</span></h3>
      <ul>{list.map(row)}</ul>
    </section>
  );

  return (
    <Panel className="mb-6" title="Receita do mês" action={
      <div className="stepper">
        <button type="button" className="press" aria-label="Mês anterior" onClick={() => onMonth(mi - 1)}><ChevronLeft className="size-4" /></button>
        <b>{monthLabel(mi, true)}</b>
        <button type="button" className="press" aria-label="Próximo mês" onClick={() => onMonth(mi + 1)}><ChevronRight className="size-4" /></button>
      </div>}>
      <p className="font-display text-4xl" data-testid="month-income">{money(month.income)}</p>
      <p className="mt-1 text-sm text-muted-foreground">É a receita que aparece na Missão. Soma tudo da lista abaixo.</p>
      {!items.length && <Empty>Nenhuma receita neste mês.</Empty>}
      {group("Repetem todo mês", fixed)}
      {group("Entradas avulsas e do extrato", loose)}

      <RecordDialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }} fields={fieldsOf(editing)} initial={record(editing) ?? null}
        onSubmit={async (values) => { await tables[kindOf(editing!)].update.mutateAsync({ id: editing!.refId!, values }); toast.success("Salvo"); setEditing(null); }} />
      <Drawer open={!!moving} onOpenChange={(o) => { if (!o) setMoving(null); }} title="Não é renda nova">
        {moving && <>
          <p>{moving.label}</p>
          <p className="font-display text-4xl">{money(moving.amount)}</p>
          <p className="mt-2 mb-6 text-sm text-muted-foreground">Ela deixa de somar na receita. O saldo da conta não muda, porque o dinheiro entrou de verdade.</p>
          <div className="grid gap-3">
            {sources.map((s) => <Button key={s.id} size="lg" variant="outline" disabled={notNew.isPending} onClick={() => move(s.id, `Ligada a ${s.name}`)}>É a renda {s.name}, {money(s.amount)}</Button>)}
            <Button size="lg" variant="outline" disabled={notNew.isPending} onClick={() => move(null, "Não conta mais como receita")}>Transferência, empréstimo ou devolução</Button>
          </div>
        </>}
      </Drawer>
    </Panel>
  );
}
