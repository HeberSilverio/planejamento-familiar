import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AskList, ChoiceSelect, LeftOut, expense, plural, short, useUsefulCategories, type Choices } from "@/components/app/ImportParts";
import { MoneyInput } from "@/components/app/MoneyInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chips } from "@/components/app/Segmented";
import { useStatementImport } from "@/lib/data/statement";
import { useFinance } from "@/lib/data/useFinance";
import { calculateCardInvoices, cardLimitUsage, invoiceDueDate, monthIndexOf, monthKey, monthLabel, todaySaoPaulo } from "@/lib/finance/engine";
import type { Category, CreditCard, FinanceData, StoredLine } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";
import { answered, classifyInvoice, invoiceMonthOf, toPayload, twinInvoice, type ReviewRow } from "@/lib/statement/classify";
import { cardOfInvoice, checkInvoice, invoiceSum, paidAhead, settledInvoice, suggestedCardName, type InvoiceFile } from "@/lib/statement/invoice";
import { normalize } from "@/lib/statement/parse";

export type InvoiceDone = { id: string; card: string; month: string; due: string; total: number; paid: boolean };

const monthName = (month: string) => monthLabel(monthIndexOf(`${month}-01`), true);
const dayIn = (text: string) => { const v = Number(text); return Number.isInteger(v) && v >= 1 && v <= 31 ? v : null; };

const NEW_CARD = "novo";

/** O cartão é escolhido olhando a fatura: nunca vem marcado sem certeza, para as compras não caírem em outro cartão. */
export function InvoiceReview(props: Omit<Parameters<typeof Review>[0], "card" | "picker">) {
  const { file, cards, onBack } = props;
  // Só os cartões que existiam ao abrir: o criado agora não deve trocar a escolha enquanto a gravação termina.
  const [known] = useState(cards);
  const [chosen, setChosen] = useState(() => cardOfInvoice(file, known)?.id ?? (known.length ? "" : NEW_CARD));
  const label = [file.bank, file.last4 && `final ${file.last4}`].filter(Boolean).join(", ");
  const picker = known.length > 0 && (
    <div className="mt-6">
      <p className="mb-2.5">De qual cartão é esta fatura?{label && <span className="text-muted-foreground"> O arquivo diz {label}.</span>}</p>
      <Chips label="Cartão desta fatura" options={[...known.map((c) => ({ value: c.id, label: c.name })), { value: NEW_CARD, label: "Outro cartão, criar pela fatura" }]} value={chosen} onChange={setChosen} />
    </div>
  );
  if (!chosen) return (
    <div className="max-w-4xl">
      <button type="button" className="text-sm text-muted-foreground" onClick={onBack}>← Trocar arquivo</button>
      <h2 className="mt-2 font-display text-4xl font-extralight">Confira a fatura</h2>
      <p className="mt-3 text-sm text-muted-foreground">{plural(file.lines.length, "linha lida", "linhas lidas")}{file.due && `, vencimento ${dateBR(file.due)}`}.</p>
      {picker}
    </div>
  );
  return <Review key={chosen} {...props} card={known.find((c) => c.id === chosen) ?? null} picker={picker} />;
}

function Review({ file, card, cards, categories, data, stored, picker, onBack, onDone }: {
  picker: React.ReactNode; file: InvoiceFile; card: CreditCard | null; cards: CreditCard[]; categories: Category[]; data: FinanceData; stored: StoredLine[];
  onBack: () => void; onDone: (d: InvoiceDone) => void;
}) {
  const { saveInvoice } = useStatementImport();
  const useful = useUsefulCategories();
  const [name, setName] = useState(card?.name ?? suggestedCardName(file));
  const [limit, setLimit] = useState<number | null>(card ? Number(card.credit_limit) : file.limit ?? null);
  const [closing, setClosing] = useState(String(card?.closing_day ?? file.closingDay ?? ""));
  const [typedDue, setDue] = useState(file.due ?? "");
  const [payDay, setPayDay] = useState(String(card?.due_day ?? (file.due ? Number(file.due.slice(8, 10)) : "")));
  const settled = useMemo(() => settledInvoice(file), [file]);
  const past = !!typedDue && typedDue < todaySaoPaulo();
  const [paidAnswer, setPaid] = useState(settled ? "sim" : "");
  // Fatura a vencer: em aberto, salvo se a pessoa disser que já pagou. Vencida: precisa responder.
  const paid = paidAnswer || (past ? "" : "nao");
  const [paidOn, setPaidOn] = useState(settled?.on ?? "");
  const [typedPaid, setTypedPaid] = useState<number | null | undefined>(undefined);
  const [choices, setChoices] = useState<Choices>({});
  const [off, setOff] = useState<Set<string>>(new Set());
  const [rejected, setRejected] = useState<Set<string>>(new Set());

  const [closingDay, dueDay] = [dayIn(closing), dayIn(payDay) ?? (typedDue ? Number(typedDue.slice(8, 10)) : null)];
  const month = typedDue && closingDay && dueDay ? invoiceMonthOf(typedDue, closingDay, dueDay) : null;
  // O vencimento calculado pelo cartão, para as parcelas caírem no mês certo mesmo quando o banco adia por causa do feriado.
  const due = month ? invoiceDueDate(month, closingDay!, dueDay!) : null;
  // A separação não pode mudar enquanto a pessoa responde: categoria criada agora só entra nas opções.
  const [known0] = useState(categories);
  const { rows, duplicates } = useMemo(
    () => classifyInvoice(file.lines, { card, month: month ?? "", due: due ?? todaySaoPaulo(), categories: known0, data, stored }),
    [file, card, month, due, known0, data, stored],
  );
  const carried = card && month ? calculateCardInvoices([card], data.transactions, data.commitments, undefined, data.cardPayments).find((i) => i.month === month)?.carried ?? 0 : 0;
  const check = useMemo(() => checkInvoice(file, carried), [file, carried]);
  const twin = cards.find((c) => c.id === twinInvoice(file.lines, stored, card?.id ?? null));
  const ahead = paidAhead(file);
  const total = settled || file.total == null ? invoiceSum(file.lines) : file.total;

  const choiceOf = (r: ReviewRow) => (r.key in choices ? choices[r.key]! : rejected.has(r.key) ? r.fallback : r.choice);
  const all: Choices = Object.fromEntries(rows.map((r) => [r.key, choiceOf(r)]));
  const set = (keys: string[], c: Choices[string]) => setChoices((s) => ({ ...s, ...Object.fromEntries(keys.map((k) => [k, c])) }));
  const toggle = (s: Set<string>, key: string) => { const next = new Set(s); if (!next.delete(key)) next.add(key); return next; };
  const group = (g: ReviewRow["group"]) => rows.filter((r) => r.group === g);
  const chosen = rows.filter((r) => r.group !== "skip" && !off.has(r.key));

  const alreadyPaid = !!card && !!month && (data.cardPayments ?? []).some((p) => p.credit_card_id === card.id && p.reference_month === month && p.paid_on);
  const askPaid = !!typedDue && !alreadyPaid;
  const paidAmount = typedPaid === undefined ? total : typedPaid;
  const badPaid = askPaid && paid === "sim" && !((paidAmount ?? 0) > 0);
  const badPaidOn = askPaid && paid === "sim" && (!paidOn || paidOn > todaySaoPaulo());
  const repeated = !card && cards.some((c) => normalize(c.name) === normalize(name));
  const missing = [!name.trim() || repeated, !typedDue, !closingDay, !!payDay && !dayIn(payDay), askPaid && !paid, badPaidOn, badPaid].filter(Boolean).length;
  const left = new Set(chosen.filter((r) => !answered(all[r.key])).map((r) => (r.question && !r.installment ? r.merchantKey : r.key))).size + missing;

  const buys = chosen.filter((r) => r.line.amount < 0);
  const parcels = buys.filter((r) => r.installment).length;
  const groups = [{ options: useful.map((c) => ({ label: c.name, choice: expense(c.id) })) }];

  const line = (r: ReviewRow) => (
    <li key={r.key} className="line st" data-off={off.has(r.key)}>
      <input type="checkbox" checked={!off.has(r.key)} aria-label={`Lançar ${r.title}, ${money(Math.abs(r.line.amount))}`} onChange={() => setOff((s) => toggle(s, r.key))} />
      <span className="w-11 text-sm text-muted-foreground">{short(r.line.date)}</span>
      <span className="grow">{r.title}<small>{r.installment ? parcelText(r.installment, due) : r.group === "in" ? r.message : r.line.description}</small></span>
      {r.group !== "in" && <ChoiceSelect label={`O que é ${r.title}`} value={all[r.key]!} groups={groups} onChange={(c) => set([r.key], c)} />}
      <span className={`font-display whitespace-nowrap text-lg ${r.line.amount > 0 ? "text-good" : ""}`}>{r.line.amount > 0 && "−"}{money(Math.abs(r.line.amount))}</span>
    </li>
  );

  function submit() {
    if (!month || !due) return;
    saveInvoice.mutate({
      card: card ? { id: card.id, closing_day: closingDay, due_day: dueDay } : { name: name.trim(), credit_limit: limit ?? 0, closing_day: closingDay, due_day: dueDay },
      month, due, paidOn: askPaid && paid === "sim" ? paidOn : null, paidAmount: (paidAmount ?? 0) + ahead, lines: chosen.map((r) => toPayload(r, all[r.key]!)),
    }, { onSuccess: (id) => onDone({ id, card: card?.id ?? "", month, due: typedDue, total, paid: alreadyPaid || (askPaid && paid === "sim") }) });
  }

  const known = group("known");
  return (
    <div className="max-w-4xl pb-40 sm:pb-28">
      <button type="button" className="text-sm text-muted-foreground" onClick={onBack}>← Trocar arquivo</button>
      <h2 className="mt-2 font-display text-4xl font-extralight">Confira a fatura</h2>
      {check.status === "ok" && <p className="mt-3 text-sm text-muted-foreground"><span className="text-good">✓</span> Leitura conferida: as compras somam o total da fatura.</p>}
      {settled && <p className="mt-3 text-sm text-muted-foreground"><span className="text-good">✓</span> O total a pagar está zerado porque a fatura já foi paga. Vou registrar as compras do mesmo jeito.</p>}
      {check.status === "none" && <p className="mt-3 text-sm text-muted-foreground">{settled ? "As" : "O arquivo não traz o total da fatura. As"} compras lidas somam {money(total)}: compare com o app do banco antes de gravar.</p>}
      {check.status === "mismatch" && <p className="ask mt-4" role="alert"><strong>! A leitura não fecha com o total da fatura.</strong> A fatura mostra {money(invoiceSum(file.lines) + check.difference)} e as compras lidas somam {money(invoiceSum(file.lines))}. Alguma compra pode ter ficado de fora ou sido lida errada, ou há saldo do mês anterior. Compare a lista com a fatura antes de gravar.</p>}
      {ahead > 0 && <p className="mt-3 text-sm text-muted-foreground">As compras somam {money(total + ahead)}. Você já tinha pago {money(ahead)} antes do fechamento, por isso o banco cobra {money(total)}.</p>}
      {twin && <p className="ask mt-4" role="alert"><strong>! Estas compras já estão no {twin.name}.</strong> Confira se você enviou o arquivo certo. Se gravar, elas contam duas vezes.</p>}
      {picker}

      <div className="mt-7 grid items-center gap-7 md:grid-cols-[260px_minmax(0,1fr)]">
        <div className="plastic">
          <b>{name || "Cartão novo"}</b>{file.last4 && !name.includes(file.last4) && <span>final {file.last4}</span>}
          <div className="mt-auto"><span>{month ? `Fatura de ${monthName(month)}` : "Fatura"}</span><p>{money(total)}</p>{typedDue && <span>vence {dateBR(typedDue)}</span>}</div>
        </div>
        <div>
          <p className="mb-3">{card ? `A fatura entra no cartão ${card.name}.` : "Vou criar este cartão com os dados da fatura."}</p>
          <div className="grid grid-cols-2 gap-x-5 gap-y-3.5">
            {!card && <>
              <Fact id="f-name" label="Nome" error={!name.trim() ? "Dê um nome ao cartão." : repeated ? "Você já tem um cartão com esse nome. Escolha-o acima ou use outro nome." : ""}><Input id="f-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Fact>
              <Fact id="f-limit" label="Limite em reais" hint={limit == null ? "Não está nesta fatura. Pode deixar vazio." : undefined}><MoneyInput id="f-limit" value={limit} onChange={setLimit} /></Fact>
            </>}
            {!file.due && <Fact id="f-due" label="Vencimento desta fatura" error={!typedDue ? "Não está neste arquivo." : ""}><Input id="f-due" type="date" value={typedDue} onChange={(e) => { setDue(e.target.value); if (!card?.due_day) setPayDay(e.target.value ? String(Number(e.target.value.slice(8, 10))) : ""); }} /></Fact>}
            {!card?.due_day && typedDue && <Fact id="f-day" label="Dia do vencimento" error={payDay && !dayIn(payDay) ? "O dia fica entre 1 e 31." : ""}><Input id="f-day" inputMode="numeric" value={payDay} onChange={(e) => setPayDay(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Fact>}
            {!card?.closing_day && <Fact id="f-closing" label="Dia do fechamento" error={closingDay ? "" : "Não está nesta fatura. O app do banco mostra como “melhor dia de compra” menos um."}
              hint="Confira no app do banco."><Input id="f-closing" inputMode="numeric" value={closing} onChange={(e) => setClosing(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Fact>}
          </div>
          {askPaid && <div className="mt-5"><p className="mb-2">{past ? `Ela venceu em ${dateBR(typedDue)}. Já foi paga?` : "Esta fatura já foi paga?"}</p><Chips label="Fatura já foi paga" options={[{ value: "sim", label: "Sim, já paguei" }, { value: "nao", label: "Ainda não" }]} value={paid} onChange={setPaid} />
            {paid === "sim" && <div className="mt-4 grid grid-cols-2 gap-x-5"><Fact id="f-paid-amount" label="Valor pago" error={badPaid ? "Quanto você pagou?" : ""} hint={(paidAmount ?? 0) < total - 0.005 ? `Ficam ${money(total - (paidAmount ?? 0))} para a próxima fatura.` : undefined}><MoneyInput id="f-paid-amount" value={paidAmount} onChange={setTypedPaid} /></Fact><Fact id="f-paid" label="Dia do pagamento" error={!paidOn ? "Quando você pagou?" : badPaidOn ? "Use uma data até hoje." : ""}><Input id="f-paid" type="date" max={todaySaoPaulo()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Fact></div>}</div>}
        </div>
      </div>

      <AskList rows={group("ask")} choices={all} onChoose={set} />

      {known.length > 0 && <section className="mt-11">
        <h3 className="font-display text-2xl">Você já tinha cadastrado</h3><p className="text-sm text-muted-foreground">Não conta em dobro.</p>
        <ul>{known.map((r) => { const no = rejected.has(r.key); return (
          <li key={r.key} className="line st">
            <span className="w-11 text-sm text-muted-foreground">{short(r.line.date)}</span>
            <span className="grow">{r.title}<small>{no ? r.line.description : <><span className="text-good">✓</span> {r.message}</>}</small></span>
            {no && <ChoiceSelect label={`O que é ${r.title}`} value={all[r.key]!} groups={groups} onChange={(c) => set([r.key], c)} />}
            <span className="font-display whitespace-nowrap text-lg">{money(Math.abs(r.line.amount))}</span>
            <button type="button" className="undo text-sm text-primary" onClick={() => { setChoices(({ [r.key]: _old, ...rest }) => rest); setRejected((s) => toggle(s, r.key)); }}>{no ? "Voltar" : "Não é isso"}</button>
          </li>); })}</ul>
      </section>}

      {group("parcel").length > 0 && <section className="mt-11"><h3 className="font-display text-2xl">Compras parceladas</h3><p className="text-sm text-muted-foreground">Já conto as próximas parcelas nos meses seguintes.</p><ul>{group("parcel").map(line)}</ul></section>}
      {group("out").length > 0 && <section className="mt-11"><h3 className="font-display text-2xl">Compras à vista</h3><p className="text-sm text-muted-foreground">Categoria sugerida pelo nome do lugar. Troque se precisar.</p><ul>{group("out").map(line)}</ul></section>}
      {group("in").length > 0 && <section className="mt-11"><h3 className="font-display text-2xl">Estornos e créditos</h3><p className="text-sm text-muted-foreground">Diminuem o valor da fatura.</p><ul>{group("in").map(line)}</ul></section>}
      <LeftOut duplicates={duplicates} skipped={group("skip")} />

      <div className="confirm">
        <p>{!chosen.length ? "Nada novo para gravar." : <><b>{plural(buys.length, "compra", "compras")}</b> de {money(-buys.reduce((s, r) => s + r.line.amount, 0))}
          {parcels > 0 && <> · <b>{plural(parcels, "parcelada", "parceladas")}</b></>}{!card && <> · <b>1 cartão novo</b></>}</>}</p>
        <Button size="lg" disabled={!chosen.length || left > 0 || saveInvoice.isPending} onClick={submit}>{saveInvoice.isPending ? "Gravando…" : chosen.length && left ? `Responda ${left} para continuar` : "Gravar"}</Button>
      </div>
    </div>
  );
}

function parcelText({ number, total }: { number: number; total: number }, due: string | null) {
  const rest = total - number;
  if (!rest) return `Parcela ${number} de ${total}. É a última.`;
  const last = due && monthLabel(monthIndexOf(due) + rest, true);
  return `Parcela ${number} de ${total}. ${rest === 1 ? "Falta 1" : `Faltam ${rest}`}${last ? `, até ${last}` : ""}.`;
}

function Fact({ id, label, hint, error, children }: { id: string; label: string; hint?: string | undefined; error?: string; children: React.ReactNode }) {
  return <div className={error ? "need" : ""}><label htmlFor={id} className="mb-1 block text-sm text-muted-foreground">{label}</label>{children}
    {error ? <small className="mt-1 block text-xs text-warn">! {error}</small> : hint && <small className="mt-1 block text-xs text-muted-foreground">{hint}</small>}</div>;
}

export function InvoiceFinished({ done, undo }: { done: InvoiceDone; undo: React.ReactNode }) {
  const { data } = useFinance();
  const card = (data.cards ?? []).find((c) => c.id === done.card);
  const usage = card && cardLimitUsage([card], data.transactions, data.commitments, data.cardPayments ?? [])[0];
  const from = monthIndexOf(`${done.month}-01`);
  const totals = new Map(calculateCardInvoices(card ? [card] : [], data.transactions, data.commitments, from + 7, data.cardPayments).map((i) => [i.month, i.total]));
  const later = [...totals].filter(([m]) => m > done.month);
  const last = Math.min(7, Math.max(1, ...later.map(([m]) => monthIndexOf(`${m}-01`) - from)));
  const bars = Array.from({ length: last + 1 }, (_, i) => ({ month: monthKey(from + i), total: totals.get(monthKey(from + i)) ?? 0 }));
  const top = Math.max(1, ...bars.map((b) => b.total));
  const coming = later.reduce((s, [, v]) => s + v, 0);
  return (
    <div className="max-w-4xl">
      <h2 className="font-display text-5xl font-extralight">Fatura importada</h2>
      <p className="mt-2 text-muted-foreground">{card ? `O ${card.name} está em Cartões e faturas` : "O cartão está em Cartões e faturas"}, e os envelopes foram atualizados.</p>
      <div className="strip strip-3 my-9">
        <div><b>{money(done.total)}</b><span>{done.paid ? "✓ paga, vencimento" : done.due < todaySaoPaulo() ? "venceu" : "vence"} {dateBR(done.due)}</span></div>
        <div>{usage && usage.limit > 0 ? <><b>{money(usage.limit - usage.used)}</b><span>de limite livre, contando as parcelas</span></> : <><b>—</b><span>limite não informado</span></>}</div>
        <div><b>{money(coming)}</b><span>em faturas que ainda virão</span></div>
      </div>
      {coming > 0 && <section>
        <h3 className="font-display text-2xl">O que já está comprometido neste cartão</h3>
        <p className="text-sm text-muted-foreground">Total de cada fatura com o que foi comprado até agora.</p>
        <div className="mt-5 flex h-48 items-end gap-1.5 border-b border-input sm:gap-3.5" role="img" aria-label={`Faturas: ${bars.map((b) => `${monthName(b.month)} ${money(b.total)}`).join(", ")}`}>
          {bars.map((b) => <div key={b.month} className="flex h-full flex-1 flex-col justify-end gap-1.5 text-center text-[11px] sm:text-xs" title={`${monthName(b.month)}: ${money(b.total)}`}>
            {Math.round(b.total).toLocaleString("pt-BR")}<i className="mx-auto block w-full max-w-11 rounded-t bg-[var(--chart-1)]" style={{ height: `${(b.total / top) * 150}px` }} /></div>)}
        </div>
        <div className="mt-1.5 flex gap-1.5 text-center text-[11px] text-muted-foreground sm:gap-3.5 sm:text-xs" aria-hidden>{bars.map((b) => <span key={b.month} className="flex-1">{monthLabel(monthIndexOf(`${b.month}-01`)).split(/[/ ]/)[0]}</span>)}</div>
      </section>}
      <p className="mt-7 max-w-[60ch] text-muted-foreground">{done.paid ? "Quando o pagamento aparecer no extrato da conta, ele sai do saldo da conta, sem contar o gasto de novo." : "Quando o pagamento aparecer no extrato da conta, esta fatura fica paga sozinha, sem contar o gasto de novo."}</p>
      <div className="mt-8 flex flex-wrap items-center gap-3"><Button asChild size="lg"><Link to="/financeiro" search={{ aba: "faturas" }}>Ver cartões e faturas</Link></Button>{undo}</div>
    </div>
  );
}
