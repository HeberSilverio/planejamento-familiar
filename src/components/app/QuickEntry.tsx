import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Drawer } from "./Drawer";
import { MoneyInput } from "./MoneyInput";
import { NewCategory } from "./NewCategory";
import { isVague } from "@/lib/setup";
import { Chips } from "./Segmented";
import { useOptions } from "@/lib/data/options";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { FRONTS, addDays, cardInstallments, todaySaoPaulo } from "@/lib/finance/engine";
import type { Account } from "@/lib/finance/types";
import { money } from "@/lib/format";

const KINDS = [{ value: "expense", label: "Gasto" }, { value: "income", label: "Dinheiro que entrou" }];
const METHODS = ["Pix", "Débito", "Dinheiro", "Boleto"].map((v) => ({ value: v, label: v }));

/** Lançamento rápido: valor primeiro, o resto em toques. */
export function QuickEntry({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return <Drawer open={open} onOpenChange={onOpenChange} title="Novo lançamento">{open && <EntryForm onDone={() => onOpenChange(false)} />}</Drawer>;
}

function EntryForm({ onDone }: { onDone: () => void }) {
  const { categories, cards, memberOpts } = useOptions();
  const accounts = (useTable<Account>("accounts").data ?? []).filter((a) => !a.archived);
  const transactions = useTableMutations("transactions");
  const commitments = useTableMutations("commitments");
  const today = todaySaoPaulo();
  const [amount, setAmount] = useState<number | null>(null);
  const [kind, setKind] = useState("expense");
  const [description, setDescription] = useState("");
  const [source, setSource] = useState("");
  const [category, setCategory] = useState("");
  const [date, setDate] = useState(today);
  const [times, setTimes] = useState("1");
  const [front, setFront] = useState("");
  const [member, setMember] = useState("");
  const [method, setMethod] = useState("");
  const [error, setError] = useState("");

  const income = kind === "income";
  const card = income ? undefined : cards.find((c) => c.id === source);
  const sources = [...accounts, ...(income ? [] : cards)].map((s) => ({ value: s.id, label: s.name }));
  const cats = categories.filter((c) => c.kind === kind && !(kind === "expense" && isVague(c.name))).map((c) => ({ value: c.id, label: c.name }));
  const canSplit = !!card?.closing_day && !!card.due_day;
  const count = canSplit ? Math.max(1, Math.min(48, Number(times) || 1)) : 1;
  const busy = transactions.insert.isPending || commitments.insert.isPending;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!amount) return setError("Digite o valor.");
    if (!description.trim()) return setError(income ? "Diga de onde veio o dinheiro." : "Diga com o que gastou.");
    if (!source) return setError(income ? "Escolha em qual conta entrou." : "Escolha a conta ou o cartão.");
    const common = { category_id: category || null, member_id: member || null, front: front || null, credit_card_id: card?.id ?? null };
    const onSuccess = () => { toast.success(`${description.trim()}: ${money(amount)}`); onDone(); };
    if (count > 1 && card?.closing_day && card.due_day) {
      commitments.insert.mutate(
        { ...common, name: description.trim(), kind: "installment", ...cardInstallments(amount, count, date, { closing_day: card.closing_day, due_day: card.due_day }) },
        { onSuccess },
      );
      return;
    }
    // Gasto da conta já saiu, a não ser que a data seja futura. No cartão, quem paga é a fatura.
    const paid = !card && date <= today;
    transactions.insert.mutate(
      {
        ...common, description: description.trim(), amount, kind, date, paid,
        ...(paid ? { paid_at: `${date}T12:00:00-03:00` } : {}),
        account_id: card ? null : source, payment_method: card ? "Crédito" : method || null,
      },
      { onSuccess },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Chips label="Tipo" options={KINDS} value={kind} onChange={(v) => { setKind(v); setCategory(""); if (cards.some((c) => c.id === source)) setSource(""); }} />
      <div><Label htmlFor="qe-amount">Valor em reais</Label><MoneyInput big autoFocus id="qe-amount" value={amount} onChange={setAmount} /></div>
      <div className="space-y-2"><Label htmlFor="qe-desc">{income ? "De onde veio" : "Com o que"}</Label>
        <Input id="qe-desc" className="h-11" placeholder={income ? "Ex.: venda do sofá" : "Ex.: compra do mercado"} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      <div className="space-y-2"><Label>{income ? "Entrou em qual conta" : "De onde saiu"}</Label>
        {sources.length === 0 ? <p className="text-sm text-muted-foreground">Cadastre uma conta em Lançar → Contas.</p>
          : <Chips label="Origem" options={sources} value={source} onChange={setSource} />}</div>
      {card && canSplit && (
        <div className="space-y-2"><Label htmlFor="qe-times">Em quantas vezes</Label>
          <div className="flex items-center gap-3">
            <Input id="qe-times" inputMode="numeric" className="w-20" value={times} onChange={(e) => setTimes(e.target.value.replace(/\D/g, "").slice(0, 2))} />
            {count > 1 && amount && <span className="text-sm text-muted-foreground">{count}x de {money(amount / count)}</span>}
          </div>
        </div>
      )}
      <div className="space-y-2"><Label>Categoria</Label>
        {cats.length > 0 && <Chips clearable label="Categoria" options={cats} value={category} onChange={setCategory} />}
        <NewCategory key={kind} kind={income ? "income" : "expense"} onCreated={setCategory} /></div>
      <div className="space-y-2"><Label htmlFor="qe-date">Quando</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Chips label="Dia" options={[{ value: today, label: "Hoje" }, { value: addDays(today, -1), label: "Ontem" }]} value={date} onChange={setDate} />
          <Input id="qe-date" type="date" className="w-40" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div></div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Mais detalhes</summary>
        <div className="mt-4 space-y-5">
          {memberOpts.length > 0 && <div className="space-y-2"><Label>Quem</Label><Chips clearable label="Quem" options={memberOpts} value={member} onChange={setMember} /></div>}
          <div className="space-y-2"><Label>Frente</Label><Chips clearable label="Frente" options={FRONTS} value={front} onChange={setFront} /></div>
          {!card && !income && <div className="space-y-2"><Label>Forma de pagamento</Label><Chips clearable label="Forma de pagamento" options={METHODS} value={method} onChange={setMethod} /></div>}
        </div>
      </details>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>Lançar</Button>
    </form>
  );
}
