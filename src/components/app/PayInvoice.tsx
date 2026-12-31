import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Drawer } from "@/components/app/Drawer";
import { MoneyInput } from "@/components/app/MoneyInput";
import { Chips } from "@/components/app/Segmented";
import { Empty, Panel } from "@/components/app/ui";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { monthIndexOf, monthLabel, todaySaoPaulo, type CardInvoice, type InvoicePayment } from "@/lib/finance/engine";
import type { Account } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";

export type SavedPayment = InvoicePayment & { id: string; account_id: string | null };

const monthName = (month: string) => monthLabel(monthIndexOf(`${month}-01`), true);

/** Paga a fatura, por inteiro ou em parte, ou corrige um pagamento já registrado. */
export function PayInvoice({ invoice, cardName, payment }: { invoice: CardInvoice; cardName: string; payment?: SavedPayment | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {payment ? <Button size="icon" variant="ghost" aria-label={`Editar pagamento, ${cardName}, ${monthName(invoice.month)}`} onClick={() => setOpen(true)}><Pencil /></Button>
        : <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Pagar</Button>}
      <Drawer open={open} onOpenChange={setOpen} title={payment ? "Editar pagamento" : `Fatura do ${cardName}`}>
        {open && <PaymentForm invoice={invoice} cardName={cardName} payment={payment} onDone={() => setOpen(false)} />}
      </Drawer>
    </>
  );
}

function PaymentForm({ invoice, cardName, payment, onDone }: { invoice: CardInvoice; cardName: string; payment?: SavedPayment | undefined; onDone: () => void }) {
  const accounts = (useTable<Account>("accounts").data ?? []).filter((a) => !a.archived);
  const { insert, update, remove } = useTableMutations("card_invoices");
  const [account, setAccount] = useState(payment?.account_id ?? "");
  const [date, setDate] = useState(payment?.paid_on ?? todaySaoPaulo());
  const [amount, setAmount] = useState<number | null>(payment?.paid_amount != null ? Number(payment.paid_amount) : Math.max(0, invoice.total) || null);
  const from = account || (payment ? "" : accounts[0]?.id ?? "");
  const paid = amount ?? 0;
  const rest = Math.round((invoice.total - paid) * 100) / 100;

  const save = () => {
    const values = { paid_on: date, account_id: from || null, paid_amount: paid };
    if (payment) update.mutate({ id: payment.id, values }, { onSuccess: () => { onDone(); toast.success("Pagamento atualizado"); } });
    else insert.mutate({ credit_card_id: invoice.creditCardId, reference_month: invoice.month, ...values }, {
      onSuccess: (row: { id: string }) => {
        onDone();
        toast.success(rest > 0 ? `Pagamento de ${money(paid)} registrado` : `Fatura do ${cardName} paga`, { action: { label: "Desfazer", onClick: () => remove.mutate(row.id) } });
      },
    });
  };

  return (
    <>
      {payment && <p className="mb-1">{cardName}, {monthName(invoice.month)}</p>}
      <p className="font-display text-4xl">{money(invoice.total)}</p>
      <p className="mt-1 text-sm text-muted-foreground">{invoice.items} {invoice.items === 1 ? "compra" : "compras"} · vence {dateBR(invoice.due)}{invoice.carried > 0 && ` · inclui ${money(invoice.carried)} da fatura anterior`}</p>
      {accounts.length === 0 && !payment ? <p className="mt-6 text-sm">Cadastre uma conta em Lançar → Contas para registrar o pagamento.</p> : (
        <div className="mt-8 space-y-6">
          <div className="space-y-2"><Label htmlFor="inv-amount">Valor pago</Label>
            <MoneyInput id="inv-amount" value={amount} onChange={setAmount} />
            {paid > 0 && rest > 0 && <p className="text-sm text-warn">! Ficam {money(rest)} para a próxima fatura. O banco cobra juros sobre esse valor, e eles entram quando você importar a próxima fatura.</p>}
            {rest < 0 && <p className="text-sm text-muted-foreground">São {money(-rest)} acima da soma das compras lançadas aqui. Essa diferença sai da conta, mas não aparece como gasto.</p>}
          </div>
          <div className="space-y-2"><Label>De qual conta saiu</Label>
            <Chips label="Conta" options={accounts.map((a) => ({ value: a.id, label: a.name }))} value={from} onChange={setAccount} />
            {!from && <p className="text-sm text-muted-foreground">Sem a conta, o pagamento não sai do saldo.</p>}</div>
          <div className="space-y-2"><Label htmlFor="inv-date">Data do pagamento</Label>
            <Input id="inv-date" type="date" value={date} max={todaySaoPaulo()} onChange={(e) => setDate(e.target.value)} /></div>
          <Button size="lg" className="w-full" disabled={insert.isPending || update.isPending || !date || date > todaySaoPaulo() || paid <= 0} onClick={save}>{payment ? "Salvar" : "Registrar pagamento"}</Button>
        </div>
      )}
    </>
  );
}

/** Pagamentos já feitos, com o valor de cada um. */
export function InvoicePayments({ invoices, payments, cards }: { invoices: CardInvoice[]; payments: SavedPayment[]; cards: { id: string; name: string; closing_day: number | null; due_day: number | null }[] }) {
  const { remove } = useTableMutations("card_invoices");
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState("");
  const nameOf = (id: string) => cards.find((c) => c.id === id)?.name ?? "Cartão";
  const key = (i: { creditCardId: string; month: string }) => `${i.creditCardId}|${i.month}`;
  const done = payments.filter((p) => p.paid_on).sort((a, b) => b.paid_on!.localeCompare(a.paid_on!));
  const open = invoices.filter((i) => i.total > 0 && !done.some((p) => p.credit_card_id === i.creditCardId && p.reference_month === i.month));
  const pick = open.find((i) => key(i) === chosen) ?? open[0];

  return (
    <Panel title="Pagamentos de fatura" action={<Button size="sm" variant="kinetic" disabled={!open.length} onClick={() => setAdding(true)}><Plus /> Registrar pagamento</Button>}>
      {!done.length ? <Empty>Nenhum pagamento ainda.</Empty> : (
        <ul className="divide-y divide-border">{done.map((p) => {
          const inv = invoices.find((i) => i.creditCardId === p.credit_card_id && i.month === p.reference_month);
          const total = inv?.total ?? 0;
          const paid = p.paid_amount != null ? Number(p.paid_amount) : total;
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 py-3">
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">{nameOf(p.credit_card_id)}, {monthName(p.reference_month)}
                <small className="block text-xs text-muted-foreground">paga em {dateBR(p.paid_on)}{!p.account_id && " · conta não informada"}{inv ? paid !== total && ` · fatura de ${money(total)}` : " · fatura sem compras"}</small></div>
              <span className="font-display mr-auto whitespace-nowrap text-lg sm:mr-0">{money(paid)}</span>
              <PayInvoice cardName={nameOf(p.credit_card_id)} payment={p}
                invoice={inv ?? { creditCardId: p.credit_card_id, month: p.reference_month, closing: "", due: "", total: 0, carried: 0, items: 0 }} />
              <Button size="icon" variant="ghost" aria-label="Excluir pagamento" onClick={() => { if (confirm("Excluir este pagamento? A fatura volta a ficar em aberto.")) remove.mutate(p.id); }}><Trash2 /></Button>
            </li>
          );
        })}</ul>
      )}
      <Drawer open={adding} onOpenChange={setAdding} title="Registrar pagamento">
        {adding && pick && <>
          <div className="mb-6 space-y-2"><Label htmlFor="inv-which" className="block">Qual fatura</Label>
            <select id="inv-which" className="pick !w-full !max-w-none" value={key(pick)} onChange={(e) => setChosen(e.target.value)}>
              {open.map((i) => <option key={key(i)} value={key(i)}>{nameOf(i.creditCardId)}, {monthName(i.month)}: {money(i.total)}</option>)}
            </select></div>
          <PaymentForm key={key(pick)} invoice={pick} cardName={nameOf(pick.creditCardId)} onDone={() => { setAdding(false); setChosen(""); }} />
        </>}
      </Drawer>
    </Panel>
  );
}
