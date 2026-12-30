import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Panel, Stat } from "@/components/app/ui";
import { CrudSection } from "@/components/app/CrudSection";
import { useTable } from "@/lib/data/tables";
import { useOptions } from "@/lib/data/options";
import { money, dateBR } from "@/lib/format";
import {
  FRONTS,
  calculateAccountBalances,
  calculateCardInvoices,
  invoicePaymentsForBalance,
  invoiceMonthFor,
  currentMonthIndex,
  monthKey,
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

type PaidInvoice = { id: string; credit_card_id: string; reference_month: string; paid_on: string | null; account_id: string | null };
import type { Account, Transaction } from "@/lib/finance/types";

const ACCOUNT_KIND_LABEL: Record<string, string> = {
  corrente: "Conta corrente", poupanca: "Poupança", carteira: "Carteira", investimento: "Investimento", outra: "Outra",
};
const accountKindOpts = Object.entries(ACCOUNT_KIND_LABEL).map(([value, label]) => ({ value, label }));

export const Route = createFileRoute("/_authenticated/financeiro")({
  head: () => ({
    meta: [
      { title: "Financeiro — Discovery" },
      { name: "description", content: "Contas, cartões, despesas fixas, parcelamentos e lançamentos da família." },
      { property: "og:title", content: "Financeiro — Discovery" },
      { property: "og:description", content: "Contas, cartões, despesas fixas, parcelamentos e lançamentos da família." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = { id: string; name: any; kind: any; amount: any; installment_amount: any; balance: any; category_id: any; day_of_month: any;
  installments_total: any; first_due_date: any; credit_card_id: any; description: any; date: any; member_id: any;
  closing_day: any; due_day: any; credit_limit: any; [k: string]: unknown };
const today = () => new Date().toISOString().slice(0, 10);
const frontOpts = FRONTS.map((f) => ({ value: f.value, label: f.label }));
const kindOpts = [{ value: "expense", label: "Despesa" }, { value: "income", label: "Receita" }];

function Line({ title, sub, value, tone }: { title: string; sub?: string | undefined; value?: string | undefined; tone?: "income" | undefined }) {
  return (
    <div className="flex justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold truncate">{title}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
      {value && <p className={tone === "income" ? "font-display font-extrabold text-primary" : "font-display font-extrabold"}>{value}</p>}
    </div>
  );
}

function Page() {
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
    const month = invoiceMonthFor(t.date, card.closing_day);
    const paid = paidInvoices.some((p) => p.credit_card_id === card.id && p.reference_month === month && p.paid_on);
    return paid ? "✓ paga na fatura" : `na fatura ${month}`;
  };
  // A tela mostra de 2 meses atrás a 5 à frente, mais as faturas antigas ainda em aberto.
  const curMi = currentMonthIndex();
  const visibleInvoices = invoices.filter((inv) => {
    if (inv.month > monthKey(curMi + 5)) return false;
    if (inv.month >= monthKey(curMi - 2)) return true;
    return !paidInvoices.some((p) => p.credit_card_id === inv.creditCardId && p.reference_month === inv.month && p.paid_on);
  });
  const transfers = useTable<Transfer>("transfers", "date").data ?? [];
  const accountBalances = calculateAccountBalances(
    accounts,
    transactions,
    undefined,
    invoicePaymentsForBalance(invoices, paidInvoices),
    transfers,
  );

  const fixed = recurring.filter((r) => r.kind === "expense").reduce((s, r) => s + Number(r.amount), 0);
  const parcels = commitments.reduce((s, c) => s + Number(c.installment_amount), 0);
  const balance = [...accountBalances.values()].reduce((s, v) => s + v, 0);

  return (
    <>
      <PageHeader eyebrow="Discovery" title="Financeiro" />
      <Panel className="mb-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Stat label="Saldo em contas (calculado)" value={money(balance)} tone="primary" />
          <Stat label="Despesas fixas/mês" value={money(fixed)} />
          <Stat label="Parcelas/mês" value={money(parcels)} tone="warn" />
          <Stat label="Cartões" value={cards.length} />
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <CrudSection<Row>
          table="recurring_transactions"
          title="Despesas e receitas fixas mensais"
          addLabel="Nova fixa"
          fields={[
            { name: "name", label: "Descrição (ex.: luz, internet)", type: "text", required: true },
            { name: "amount", label: "Valor (R$)", type: "number", required: true, min: 0 },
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
            { name: "installment_amount", label: "Valor da parcela (R$)", type: "number", required: true, min: 0 },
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
              sub={`${c.installments_total ? `${c.installments_total}x` : "Recorrente"} · desde ${dateBR(c.first_due_date)}${c.credit_card_id ? ` · ${name(cards, c.credit_card_id)}` : ""}`}
              value={money(c.installment_amount)}
            />
          )}
        />
        <CrudSection<Row>
          table="transactions"
          title="Lançamentos avulsos"
          addLabel="Novo lançamento"
          orderBy="date"
          fields={[
            { name: "description", label: "Descrição", type: "text", required: true },
            { name: "amount", label: "Valor (R$)", type: "number", required: true, min: 0 },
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
          ]}
          render={(t) => (
            <Line
              title={t.description}
              sub={`${dateBR(t.date)} · ${name(categories, t.category_id) ?? "Sem categoria"}${t.member_id ? ` · ${name(members, t.member_id)}` : ""}${t.kind === "expense" ? ` · ${expenseStatus(t)}` : ""}`}
              value={money(t.amount)}
              tone={t.kind === "income" ? "income" : undefined}
            />
          )}
        />
        <CrudSection<Row>
          table="categories"
          title="Categorias"
          addLabel="Nova categoria"
          orderBy="name"
          fields={[
            { name: "name", label: "Nome", type: "text", required: true },
            { name: "kind", label: "Tipo", type: "select", options: kindOpts, default: "expense", required: true },
          ]}
          render={(c) => <Line title={c.name} sub={c.kind === "income" ? "Receita" : "Despesa"} />}
        />
        <CrudSection<Account>
          table="accounts"
          title="Contas bancárias"
          addLabel="Nova conta"
          fields={[
            { name: "name", label: "Nome (ex.: Nubank)", type: "text", required: true },
            { name: "kind", label: "Tipo", type: "select", options: accountKindOpts, default: "corrente", required: true },
            { name: "opening_balance", label: "Saldo inicial", type: "number", default: 0, required: true },
            { name: "opening_date", label: "Data do saldo inicial", type: "date", default: today(), required: true },
          ]}
          render={(a) => (
            <Line
              title={a.name}
              sub={`${ACCOUNT_KIND_LABEL[a.kind] ?? a.kind} · saldo inicial ${money(Number(a.opening_balance))} em ${dateBR(a.opening_date)}`}
              value={money(accountBalances.get(a.id) ?? 0)}
              tone="income"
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
            { name: "amount", label: "Valor (R$)", type: "number", required: true, min: 0.01 },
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
        <CrudSection<Row>
          table="credit_cards"
          title="Cartões de crédito"
          addLabel="Novo cartão"
          fields={[
            { name: "name", label: "Nome", type: "text", required: true },
            { name: "credit_limit", label: "Limite (R$)", type: "number", required: true, min: 0, default: 0 },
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
        <Panel title="Faturas de cartão" className="lg:col-span-2">
          {visibleInvoices.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nenhuma compra ou parcela no cartão ainda. Para calcular a fatura, o cartão precisa de dia de fechamento e de vencimento.
            </p>
          )}
          {visibleInvoices.map((inv) => {
            const paid = paidInvoices.find((p) => p.credit_card_id === inv.creditCardId && p.reference_month === inv.month);
            return (
              <Line
                key={`${inv.creditCardId}-${inv.month}`}
                title={`${name(creditCards, inv.creditCardId) ?? "Cartão"} · fatura ${inv.month}`}
                sub={`fecha ${dateBR(inv.closing)} · vence ${dateBR(inv.due)} · ${inv.items} item(ns) · ${paid?.paid_on ? `paga em ${dateBR(paid.paid_on)}` : "em aberto"}`}
                value={money(inv.total)}
              />
            );
          })}
          <p className="mt-3 text-xs text-muted-foreground">
            Compras até o dia do fechamento entram na fatura que fecha naquele mês. O total soma os lançamentos e as parcelas ligadas ao cartão. São mostradas as faturas de 2 meses atrás a 5 à frente.
          </p>
        </Panel>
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
                sub={`paga em ${p.paid_on ? dateBR(p.paid_on) : "—"} · de ${name(accounts, p.account_id) ?? "conta removida"}`}
                value={inv ? money(inv.total) : "fatura sem compras"}
              />
            );
          }}
        />
      </div>
    </>
  );
}
