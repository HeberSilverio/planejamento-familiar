import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Drawer } from "./Drawer";
import { Chips } from "./Segmented";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { todaySaoPaulo, type CardInvoice } from "@/lib/finance/engine";
import type { Account } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";

/** Botão que registra o pagamento de uma fatura: conta de onde saiu e data. */
export function PayInvoice({ invoice, cardName }: { invoice: CardInvoice; cardName: string }) {
  const accounts = (useTable<Account>("accounts").data ?? []).filter((a) => !a.archived);
  const { insert, remove } = useTableMutations("card_invoices");
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState("");
  const [date, setDate] = useState(todaySaoPaulo());
  const from = account || accounts[0]?.id || "";

  const pay = () => insert.mutate(
    { credit_card_id: invoice.creditCardId, reference_month: invoice.month, paid_on: date, account_id: from },
    {
      onSuccess: (row: { id: string }) => {
        setOpen(false);
        toast.success(`Fatura do ${cardName} paga`, { action: { label: "Desfazer", onClick: () => remove.mutate(row.id) } });
      },
    },
  );

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Pagar</Button>
      <Drawer open={open} onOpenChange={setOpen} title={`Fatura do ${cardName}`}>
        <p className="font-display text-4xl">{money(invoice.total)}</p>
        <p className="mt-1 text-sm text-muted-foreground">{invoice.items} {invoice.items === 1 ? "compra" : "compras"} · vence {dateBR(invoice.due)}</p>
        {accounts.length === 0 ? <p className="mt-6 text-sm">Cadastre uma conta em Lançar → Contas para registrar o pagamento.</p> : (
          <div className="mt-8 space-y-6">
            <div className="space-y-2"><Label>De qual conta saiu</Label>
              <Chips label="Conta" options={accounts.map((a) => ({ value: a.id, label: a.name }))} value={from} onChange={setAccount} /></div>
            <div className="space-y-2"><Label htmlFor="inv-date">Data do pagamento</Label>
              <Input id="inv-date" type="date" value={date} max={todaySaoPaulo()} onChange={(e) => setDate(e.target.value)} /></div>
            <Button size="lg" className="w-full" disabled={insert.isPending || !date} onClick={pay}>Registrar pagamento</Button>
          </div>
        )}
      </Drawer>
    </>
  );
}
