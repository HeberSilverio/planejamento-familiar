import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/app/ui";
import { useTogglePaid } from "@/lib/data/payments";
import { useOptions } from "@/lib/data/options";
import { money, dateBR } from "@/lib/format";
import { PayInvoice } from "@/components/app/PayInvoice";
import { todaySaoPaulo, addDays, daysBetween, nextManeuvers } from "@/lib/finance/engine";
import type { FinanceData, MonthItem, MonthResult } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

function PayButton({ item, paidOn }: { item: MonthItem; paidOn?: string }) {
  const toggle = useTogglePaid();
  if (!item.payType) return null;
  if (item.payType === "invoice") {
    return item.paid ? null : (
      <Button size="sm" variant="ghost" asChild><Link to="/financeiro" search={{ aba: "faturas" }}>Pagar fatura</Link></Button>
    );
  }
  return item.paid ? (
    <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate({ item, paid: false })}>
      <RotateCcw className="size-3.5" /> Reabrir
    </Button>
  ) : (
    <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate({ item, paid: true, paidOn: paidOn ?? todaySaoPaulo() })}>
      <Check className="size-3.5" /> Pagar
    </Button>
  );
}

/** Conta vencida: escolhe a data em que foi paga (sai do caixa nesse mês). */
function LatePay({ item }: { item: MonthItem }) {
  const [date, setDate] = useState(todaySaoPaulo());
  return (
    <span className="ml-auto flex items-center gap-1">
      <label className="text-xs text-muted-foreground">
        <span className="sr-only">Data do pagamento</span>
        <input type="date" value={date} max={todaySaoPaulo()} onChange={(e) => setDate(e.target.value)}
          className="rounded-md border border-input bg-transparent px-2 py-1 text-xs" title="Data em que foi paga" />
      </label>
      <PayButton item={item} paidOn={date} />
    </span>
  );
}

/** Contas e faturas a pagar, em ordem de vencimento, com pagamento na própria linha. */
export function Maneuvers({ data, front = "all", limit = 6 }: { data: FinanceData; front?: string; limit?: number }) {
  const { members, cards, name } = useOptions();
  const [all, setAll] = useState(false);
  const today = todaySaoPaulo();
  const list = nextManeuvers(data, today).filter((m) => front === "all" || (m.type === "bill" && m.bill.front === front));
  if (list.length === 0) return <Empty>Nenhum pagamento nos próximos 30 dias.</Empty>;
  return (
    <>
      <ul>
        {(all ? list : list.slice(0, limit)).map((m) => {
          const late = m.due < today;
          const days = daysBetween(today, m.due);
          const when = late ? `✕ ${-days} ${days === -1 ? "dia" : "dias"} em atraso` : days === 0 ? "! vence hoje" : days === 1 ? "vence amanhã" : `vence em ${days} dias`;
          const title = m.type === "bill" ? m.bill.label : `Fatura ${name(cards, m.invoice.creditCardId) ?? "do cartão"}`;
          const who = m.type === "bill" ? name(members, m.bill.memberId) : undefined;
          return (
            <li key={m.type === "bill" ? `${m.bill.payType}-${m.bill.refId}-${m.due}` : `${m.invoice.creditCardId}-${m.invoice.month}`} className="line">
              <span className={cn("dot", late ? "crit" : days <= 3 && "warn")} />
              <span className="grow">{title}
                <small><span className={late ? "text-destructive" : days <= 3 ? "text-warn" : ""}>{when}</span> · {dateBR(m.due).slice(0, 5)}{who && ` · ${who}`}</small>
              </span>
              <span className="v font-display">{money(m.amount)}</span>
              {m.type === "invoice" ? <PayInvoice invoice={m.invoice} cardName={name(cards, m.invoice.creditCardId) ?? "cartão"} />
                : late ? <LatePay item={m.bill} /> : <PayButton item={m.bill} />}
            </li>
          );
        })}
      </ul>
      {list.length > limit && <Button variant="ghost" size="sm" className="mt-3" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Ver todos (${list.length})`}</Button>}
    </>
  );
}

/** Composição de um mês, como a fatura de um app de banco. */
export function MonthDetail({ month }: { month: MonthResult }) {
  const today = todaySaoPaulo();
  const soonLimit = addDays(today, 3);
  const groups: [string, MonthItem[]][] = [
    ["Receitas", month.items.filter((i) => i.group === "income")],
    ["Despesas", month.items.filter((i) => i.group === "expense")],
    ["Investimentos", month.items.filter((i) => i.group === "investment")],
  ];
  const tag = (i: MonthItem) => {
    const t: { text: string; cls: string }[] = [];
    if (i.payType) {
      if (i.paid) t.push({ text: "paga", cls: "bg-good/15 text-good" });
      else if (i.dueDate && i.dueDate < today) t.push({ text: "vencida", cls: "bg-destructive/15 text-destructive" });
      else if (i.dueDate && i.dueDate <= soonLimit) t.push({ text: "vence em breve", cls: "bg-warn/15 text-warn" });
      else t.push({ text: i.payType === "invoice" ? "na fatura" : "em aberto", cls: "bg-muted text-muted-foreground" });
    }
    if (i.recurring) t.push({ text: "recorrente", cls: "bg-muted text-muted-foreground" });
    if (i.isLast) t.push({ text: "última parcela", cls: "bg-good/15 text-good" });
    if (i.countsTowardGoal) t.push({ text: "conta na meta", cls: "bg-warn/15 text-warn" });
    return t;
  };
  return (
    <div className="space-y-6">
      {groups.map(([title, list]) => (
        <div key={title}>
          <p className="eyebrow mb-2">{title} · {money(list.reduce((s, i) => s + i.amount, 0))}</p>
          {list.length === 0 ? <p className="text-sm text-muted-foreground">Nada neste mês.</p> : (
            <ul className="divide-y divide-border text-sm">
              {list.map((i, idx) => (
                <li key={idx} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-mono text-xs text-muted-foreground w-14">{i.dueDate ? dateBR(i.dueDate).slice(0, 5) : i.day ? `dia ${i.day}` : "—"}</span>
                  <span className="flex-1 min-w-[8rem]">{i.label} {i.note && i.note !== "recorrente" && <span className="text-xs text-muted-foreground">({i.note})</span>}</span>
                  {tag(i).map((t) => <span key={t.text} className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", t.cls)}>{t.text}</span>)}
                  <span className="font-display w-28 text-right">{money(i.amount)}</span>
                  {i.payType && <PayButton item={i} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
