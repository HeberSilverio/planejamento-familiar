import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ChevronLeft, ChevronRight, FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Empty, PageHeader, Panel, Stat } from "@/components/app/ui";
import { CrudSection, RecordDialog, type Field } from "@/components/app/CrudSection";
import { EntryTabs } from "@/components/app/EntryTabs";
import { PayInvoice } from "@/components/app/PayInvoice";
import { SortOthers } from "@/components/app/SortOthers";
import { QuickEntry } from "@/components/app/QuickEntry";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { useOptions } from "@/lib/data/options";
import { money, dateBR } from "@/lib/format";
import {
  FRONTS,
  calculateAccountBalances,
  calculateCardInvoices,
  invoicePaymentsForBalance,
  statementMovements,
  invoiceMonthFor,
  currentMonthIndex,
  monthKey,
  monthIndexOf,
  monthLabel,
  todaySaoPaulo,
  addDays,
  type CardInvoice,
} from "@/lib/finance/engine";
import type { Commitment, CreditCard } from "@/lib/finance/types";

type Transfer = {
  id: string; from_account_id: string | null; to_account_id: string | null; amount: number; date: string;
  kind: string; description: string | null;
};
const transferKindOpts = [
  { value: "transferencia", label: "Transferência entre contas" },
  { value: "pro_labore", label: "Pró-labore (empresa → pessoal)" },
];

type PaidInvoice = { id: string; credit_card_id: string; reference_month: string; paid_on: string | null; account_id: string | null; paid_amount?: number | null };
import type { Account, StoredLine, Transaction } from "@/lib/finance/types";

const ACCOUNT_KIND_LABEL: Record<string, string> = {
  corrente: "Conta corrente", poupanca: "Poupança", carteira: "Carteira", investimento: "Investimento", outra: "Outra",
};
const accountKindOpts = Object.entries(ACCOUNT_KIND_LABEL).map(([value, label]) => ({ value, label }));

export const Route = createFileRoute("/_authenticated/financeiro")({
  validateSearch: (s: Record<string, unknown>): { aba?: string } => (typeof s["aba"] === "string" ? { aba: s["aba"] } : {}),
  head: () => ({
    meta: [
      { title: "Lançar — Discovery" },
      { name: "description", content: "Contas, cartões, despesas fixas, parcelamentos e lançamentos da família." },
    ],
  }),
  component: Page,
});

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = { id: string; name: any; kind: any; amount: any; installment_amount: any; balance: any; category_id: any; day_of_month: any;
  installments_total: any; first_due_date: any; credit_card_id: any; description: any; date: any; member_id: any;
  closing_day: any; due_day: any; credit_limit: any; [k: string]: unknown };
const today = todaySaoPaulo;
const frontOpts = FRONTS.map((f) => ({ value: f.value, label: f.label }));
const kindOpts = [{ value: "expense", label: "Despesa" }, { value: "income", label: "Receita" }];

function Line({ title, sub, value, tone }: { title: string; sub?: string | undefined; value?: string | undefined; tone?: "income" | undefined }) {
  return (
    <div className="flex justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate">{title}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
      {value && <p className={tone === "income" ? "font-display whitespace-nowrap text-good" : "font-display whitespace-nowrap"}>{value}</p>}
    </div>
  );
}

function Page() {
  const aba = Route.useSearch().aba ?? "lancamentos";
  const [entry, setEntry] = useState(false);
  const { members, categories, cards, memberOpts, expenseCatOpts, catOpts, cardOpts, name } = useOptions();
  const accounts = useTable<Account>("accounts").data ?? [];
  const recurring = useTable<Row>("recurring_transactions").data ?? [];
  const commitments = useTable<Row>("commitments").data ?? [];
  const transactions = (useTable<Transaction>("transactions", "date").data ?? []);
  const accountOpts = accounts.map((a) => ({ value: a.id, label: a.name }));
  const creditCards = useTable<CreditCard>("credit_cards").data ?? [];
  const paidInvoices = useTable<PaidInvoice>("card_invoices").data ?? [];
  const cardCommitments = useTable<Commitment>("commitments").data ?? [];
  const invoices = calculateCardInvoices(creditCards, transactions, cardCommitments);
  const expenseStatus = (t: Row) => {
    const card = creditCards.find((c) => c.id === t.credit_card_id);
    if (!card?.closing_day || !card.due_day) return t["paid"] ? "✓ paga" : "pendente";
    const month = (t["invoice_month"] as string | null) ?? invoiceMonthFor(t.date, card.closing_day);
    const paid = paidInvoices.some((p) => p.credit_card_id === card.id && p.reference_month === month && p.paid_on);
    return paid ? "✓ paga na fatura" : `na fatura de ${monthLabel(monthIndexOf(`${month}-01`))}`;
  };
  // A tela mostra de 2 meses atrás a 5 à frente, mais as faturas antigas ainda em aberto.
  const curMi = currentMonthIndex();
  const visibleInvoices = invoices.filter((inv) => {
    if (inv.month > monthKey(curMi + 5)) return false;
    if (inv.month >= monthKey(curMi - 2)) return true;
    return !paidInvoices.some((p) => p.credit_card_id === inv.creditCardId && p.reference_month === inv.month && p.paid_on);
  });
  const transfers = useTable<Transfer>("transfers", "date").data ?? [];
  const statement = useTable<StoredLine>("statement_lines", "date").data ?? [];
  const accountBalances = calculateAccountBalances(
    accounts,
    transactions,
    undefined,
    [...invoicePaymentsForBalance(invoices, paidInvoices), ...statementMovements(statement)],
    transfers,
  );

  const fixed = recurring.filter((r) => r.kind === "expense").reduce((s, r) => s + Number(r.amount), 0);
  const parcels = commitments.reduce((s, c) => s + Number(c.installment_amount), 0);
  const balance = [...accountBalances.values()].reduce((s, v) => s + v, 0);

  const fields: Field[] = [
    { name: "description", label: "Descrição", type: "text", required: true },
    { name: "amount", label: "Valor (R$)", type: "money", required: true, min: 0 },
    { name: "kind", label: "Tipo", type: "select", options: kindOpts, default: "expense", required: true },
    { name: "date", label: "Data / vencimento", type: "date", required: true, default: today() },
    { name: "paid", label: "Paga", type: "bool", default: false, hint: "Marque se já foi paga. No cartão não precisa: fica paga quando a fatura for paga." },
    { name: "payment_method", label: "Forma de pagamento", type: "select", options: ["Pix", "Débito", "Crédito", "Dinheiro", "Boleto"].map((v) => ({ value: v, label: v })) },
    { name: "front", label: "Frente", type: "select", options: frontOpts },
    { name: "category_id", label: "Categoria", type: "select", options: catOpts },
    { name: "member_id", label: "Membro", type: "select", options: memberOpts },
    { name: "account_id", label: "Conta", type: "select", options: accountOpts },
    { name: "credit_card_id", label: "Cartão", type: "select", options: cardOpts },
    { name: "reimbursed_on", label: "Reembolsado em", type: "date", hint: "Só para a frente Reembolsável, quando o dinheiro voltar." },
  ];
  const invoiceLine = (inv: CardInvoice) => {
    const paid = paidInvoices.find((p) => p.credit_card_id === inv.creditCardId && p.reference_month === inv.month && p.paid_on);
    const cardName = name(creditCards, inv.creditCardId) ?? "Cartão";
    const late = !paid && inv.due < today();
    return (
      <li key={`${inv.creditCardId}-${inv.month}`} className="line">
        <span className={`dot ${paid ? "good" : late ? "crit" : ""}`} />
        <span className="grow">{cardName}, {monthLabel(monthIndexOf(`${inv.month}-01`), true)}
          <small>{paid ? `✓ paga em ${dateBR(paid.paid_on)}` : `${late ? "✕ venceu" : "vence"} ${dateBR(inv.due)} · fecha ${dateBR(inv.closing)}`} · {inv.items} {inv.items === 1 ? "item" : "itens"}</small>
        </span>
        <span className="font-display text-lg">{money(inv.total)}</span>
        {!paid && <PayInvoice invoice={inv} cardName={cardName} />}
      </li>
    );
  };

  return (
    <>
      <PageHeader title="Lançar"><Button variant="outline" asChild><Link to="/importar"><FileUp /> Importar extrato ou fatura</Link></Button><Button onClick={() => setEntry(true)}><Plus /> Novo lançamento</Button></PageHeader>
      <QuickEntry open={entry} onOpenChange={setEntry} />
      <EntryTabs value={aba} />
      {(aba === "lancamentos" || aba === "fixas") && <SortOthers />}

      {aba === "lancamentos" && (
        <TransactionList transactions={transactions} fields={fields} onNew={() => setEntry(true)}
          sub={(t) => [name(categories, t.category_id) ?? "Sem categoria", name(members, t.member_id), name(accounts, t.account_id) ?? name(cards, t.credit_card_id), t.kind === "expense" ? expenseStatus(t as unknown as Row) : null].filter(Boolean).join(" · ")} />
      )}

      {aba === "fixas" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 sm:max-w-md">
            <Stat label="Despesas fixas por mês" value={money(fixed)} />
            <Stat label="Parcelas por mês" value={money(parcels)} />
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <CrudSection<Row>
              table="recurring_transactions"
              title="Despesas e receitas fixas mensais"
              addLabel="Nova fixa"
              fields={[
                { name: "name", label: "Descrição (ex.: luz, internet)", type: "text", required: true },
                { name: "amount", label: "Valor (R$)", type: "money", required: true, min: 0 },
                { name: "kind", label: "Tipo", type: "select", options: kindOpts, default: "expense", required: true },
                { name: "front", label: "Frente", type: "select", options: frontOpts },
                { name: "category_id", label: "Categoria", type: "select", options: catOpts },
                { name: "day_of_month", label: "Dia do vencimento", type: "int", min: 1 },
                { name: "start_date", label: "Início", type: "date", required: true, default: today() },
                { name: "end_date", label: "Término (opcional)", type: "date" },
              ]}
              render={(r) => (
                <Line
                  title={r.name}
                  sub={`${name(categories, r.category_id) ?? "Sem categoria"}${r.day_of_month ? ` · dia ${r.day_of_month}` : ""}`}
                  value={money(r.amount)}
                  tone={r.kind === "income" ? "income" : undefined}
                />
              )}
            />
            <CrudSection<Row>
              table="commitments"
              title="Compromissos e parcelamentos"
              addLabel="Novo compromisso"
              fields={[
                { name: "name", label: "Descrição (ex.: consórcio)", type: "text", required: true },
                { name: "kind", label: "Tipo", type: "select", required: true, default: "installment", options: [{ value: "installment", label: "Parcelado" }, { value: "recurring", label: "Recorrente" }] },
                { name: "installment_amount", label: "Valor da parcela (R$)", type: "money", required: true, min: 0 },
                { name: "installments_total", label: "Nº de parcelas", type: "int", min: 1, hint: "Deixe vazio se for recorrente sem fim." },
                { name: "first_due_date", label: "1º vencimento", type: "date", required: true, default: today(), hint: "No cartão, é o vencimento da fatura da primeira parcela." },
                { name: "due_day", label: "Dia do vencimento", type: "int", min: 1 },
                { name: "front", label: "Frente", type: "select", options: frontOpts },
                { name: "category_id", label: "Categoria", type: "select", options: expenseCatOpts },
                { name: "credit_card_id", label: "Cartão", type: "select", options: cardOpts },
                { name: "member_id", label: "Responsável", type: "select", options: memberOpts },
                { name: "counts_toward_goal", label: "Conta na meta de investimento (ex.: consórcio)", type: "bool", default: false },
                { name: "notes", label: "Observações", type: "text" },
              ]}
              render={(c) => (
                <Line
                  title={c.name}
                  sub={`${c.installments_total ? (Number(c["first_installment"] ?? 1) > 1 ? `Parcelas ${c["first_installment"]} a ${Number(c["first_installment"]) + Number(c.installments_total) - 1}` : `${c.installments_total}x`) : "Recorrente"} · desde ${dateBR(c.first_due_date)}${c.credit_card_id ? ` · ${name(cards, c.credit_card_id)}` : ""}`}
                  value={money(c.installment_amount)}
                />
              )}
            />
          </div>
        </div>
      )}

      {aba === "faturas" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="Faturas" action={<Button size="sm" variant="kinetic" asChild><Link to="/importar" search={{ tipo: "fatura" }}><FileUp /> Importar fatura</Link></Button>}>
            {visibleInvoices.length === 0
              ? <Empty>Nenhuma compra no cartão ainda. O cartão precisa ter dia de fechamento e de vencimento.</Empty>
              : <ul>{visibleInvoices.map(invoiceLine)}</ul>}
            <p className="mt-4 text-xs text-muted-foreground">Compras até o dia do fechamento entram na fatura daquele mês. Aparecem as faturas de 2 meses atrás a 5 à frente.</p>
          </Panel>
          <div className="space-y-6">
            <CrudSection<Row>
              table="credit_cards"
              title="Cartões de crédito"
              addLabel="Novo cartão"
              fields={[
                { name: "name", label: "Nome", type: "text", required: true },
                { name: "credit_limit", label: "Limite (R$)", type: "money", required: true, min: 0, default: 0 },
                { name: "closing_day", label: "Dia de fechamento", type: "int", min: 1 },
                { name: "due_day", label: "Dia de vencimento", type: "int", min: 1 },
              ]}
              render={(c) => (
                <Line
                  title={c.name}
                  sub={`Fecha dia ${c.closing_day ?? "—"} · vence dia ${c.due_day ?? "—"}`}
                  value={money(c.credit_limit)}
                />
              )}
            />
            <CrudSection<PaidInvoice>
              table="card_invoices"
              title="Pagamentos de fatura"
              addLabel="Registrar pagamento"
              fields={[
                { name: "credit_card_id", label: "Cartão", type: "select", options: cardOpts, required: true },
                { name: "reference_month", label: "Fatura (mês em que fecha)", type: "text", required: true, hint: "Formato AAAA-MM, ex.: 2026-12" },
                { name: "paid_on", label: "Data do pagamento", type: "date", required: true, default: today() },
                { name: "account_id", label: "Pago de qual conta", type: "select", options: accountOpts, required: true },
              ]}
              render={(p) => {
                const inv = invoices.find((i) => i.creditCardId === p.credit_card_id && i.month === p.reference_month);
                return (
                  <Line
                    title={`${name(creditCards, p.credit_card_id) ?? "Cartão"} · ${p.reference_month}`}
                    sub={`paga em ${p.paid_on ? dateBR(p.paid_on) : "—"} · de ${name(accounts, p.account_id) ?? "conta não informada"}`}
                    value={inv ? money(inv.total) : "fatura sem compras"}
                  />
                );
              }}
            />
          </div>
        </div>
      )}

      {aba === "contas" && (
        <div className="space-y-6">
          <Stat label="Saldo somado das contas" value={<span className="text-4xl">{money(balance)}</span>} />
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <CrudSection<Account>
              table="accounts"
              title="Contas bancárias"
              addLabel="Nova conta"
              fields={[
                { name: "name", label: "Nome (ex.: Nubank)", type: "text", required: true },
                { name: "kind", label: "Tipo", type: "select", options: accountKindOpts, default: "corrente", required: true },
                { name: "opening_balance", label: "Saldo inicial (R$)", type: "money", allowNegative: true, default: 0, required: true },
                { name: "opening_date", label: "Data do saldo inicial", type: "date", default: today(), required: true },
              ]}
              render={(a) => (
                <Line
                  title={a.name}
                  sub={`${ACCOUNT_KIND_LABEL[a.kind] ?? a.kind} · saldo inicial ${money(Number(a.opening_balance))} em ${dateBR(a.opening_date)}`}
                  value={money(accountBalances.get(a.id) ?? 0)}
                />
              )}
            />
            <CrudSection<Transfer>
              table="transfers"
              title="Transferências e pró-labore"
              addLabel="Nova transferência"
              orderBy="date"
              fields={[
                { name: "kind", label: "Tipo", type: "select", options: transferKindOpts, default: "transferencia", required: true },
                { name: "from_account_id", label: "Sai da conta", type: "select", options: accountOpts, required: true },
                { name: "to_account_id", label: "Entra na conta", type: "select", options: accountOpts, required: true },
                { name: "amount", label: "Valor (R$)", type: "money", required: true, min: 0.01 },
                { name: "date", label: "Data", type: "date", required: true, default: today() },
                { name: "description", label: "Descrição", type: "text" },
              ]}
              render={(tr) => (
                <Line
                  title={`${name(accounts, tr.from_account_id) ?? "Conta removida"} → ${name(accounts, tr.to_account_id) ?? "Conta removida"}`}
                  sub={`${dateBR(tr.date)} · ${tr.kind === "pro_labore" ? "Pró-labore" : "Transferência"}${tr.description ? ` · ${tr.description}` : ""}`}
                  value={money(tr.amount)}
                />
              )}
            />
          </div>
        </div>
      )}
    </>
  );
}

function dayLabel(date: string) {
  if (date === today()) return "Hoje";
  if (date === addDays(today(), -1)) return "Ontem";
  const text = new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return text[0]!.toUpperCase() + text.slice(1);
}

/** Lançamentos de um mês, por dia. Com texto na busca, procura em todos os meses. */
function TransactionList({ transactions, fields, sub, onNew }: { transactions: Transaction[]; fields: Field[]; sub: (t: Transaction) => string; onNew: () => void }) {
  const { update, remove } = useTableMutations("transactions");
  const [mi, setMi] = useState(currentMonthIndex());
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Transaction | null>(null);
  const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const term = plain(search.trim());
  const shown = transactions.filter((t) => (term ? plain(`${t.description} ${sub(t)}`).includes(term) : monthIndexOf(t.date) === mi));
  const days = [...new Set(shown.map((t) => t.date))].sort().reverse();
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input aria-label="Buscar lançamento" className="h-11 min-w-48 flex-1 rounded-full px-5" placeholder="Buscar por nome, categoria ou conta" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="stepper">
          <button type="button" className="press" aria-label="Mês anterior" onClick={() => setMi(mi - 1)}><ChevronLeft className="size-4" /></button>
          <b>{monthLabel(mi, true)}</b>
          <button type="button" className="press" aria-label="Próximo mês" onClick={() => setMi(mi + 1)}><ChevronRight className="size-4" /></button>
        </div>
      </div>
      {days.length === 0 && (
        <div className="py-16 text-center">
          <p className="font-display text-2xl">{term ? "Nada encontrado" : "Nenhum lançamento neste mês"}</p>
          {!term && <Button className="mt-5" onClick={onNew}><Plus /> Lançar o primeiro</Button>}
        </div>
      )}
      {days.map((day) => (
        <section key={day}>
          <h2 className="pt-7 pb-1 text-sm text-muted-foreground">{dayLabel(day)}</h2>
          <ul>
            {shown.filter((t) => t.date === day).map((t) => (
              <li key={t.id} className="line">
                <span className="grow">{t.description}<small>{sub(t)}</small></span>
                <span className={`font-display text-lg ${t.kind === "income" ? "text-good" : ""}`}>{t.kind === "income" ? "+" : ""}{money(t.amount)}</span>
                <span>
                  <Button size="icon" variant="ghost" aria-label={`Editar ${t.description}`} onClick={() => setEditing(t)}><Pencil /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Excluir ${t.description}`} onClick={() => { if (confirm(`Excluir "${t.description}"?`)) remove.mutate(t.id); }}><Trash2 /></Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <RecordDialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }} fields={fields} initial={editing}
        onSubmit={async (values) => { await update.mutateAsync({ id: editing!.id, values }); toast.success("Salvo"); setEditing(null); }} />
    </>
  );
}
