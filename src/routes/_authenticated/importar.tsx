import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/ui";
import { NewCategory } from "@/components/app/NewCategory";
import { Chips } from "@/components/app/Segmented";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStatementImport } from "@/lib/data/statement";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { useFinance } from "@/lib/data/useFinance";
import {
  addDays, calculateAccountBalances, calculateCardInvoices, calculateMonthlyBalance, incomeAmountInMonth, invoicePaymentsForBalance,
  monthIndexOf, statementMovements, todaySaoPaulo,
} from "@/lib/finance/engine";
import type { Account, Category, FinanceData, StatementImport, StoredLine } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";
import { classifyStatement, summarizeReview, toPayload, type Choice, type ClassifyContext, type ReviewRow } from "@/lib/statement/classify";
import { checkStatement, type Checkpoint, type Statement, type StatementLine } from "@/lib/statement/parse";
import { PasswordNeeded, readStatement } from "@/lib/statement/read";

export const Route = createFileRoute("/_authenticated/importar")({
  head: () => ({ meta: [{ title: "Importar extrato — Discovery" }, { name: "description", content: "Envie o extrato do banco e confira os lançamentos antes de gravar." }] }),
  component: Page,
});

type Review = { account: Account; statement: Statement; rows: ReviewRow[]; duplicates: StatementLine[] };
type Done = { id: string; account: Account; summary: ReturnType<typeof summarizeReview>; closing: Checkpoint | undefined; hasOlder: boolean };
type PaidRow = { id: string; credit_card_id: string; reference_month: string; paid_on: string | null; account_id: string | null; paid_amount: number | null };

const short = (d: string) => dateBR(d).slice(0, 5);

function Page() {
  const { data, isLoading } = useFinance();
  const accountsQuery = useTable<Account>("accounts");
  const categories = useTable<Category>("categories");
  const transfers = useTable<ClassifyContext["transfers"][number]>("transfers", "date");
  const stored = useTable<StoredLine>("statement_lines", "date");
  const [review, setReview] = useState<Review | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const accounts = useMemo(() => (accountsQuery.data ?? []).filter((a) => !a.archived), [accountsQuery.data]);
  const loading = isLoading || accountsQuery.isLoading || categories.isLoading || transfers.isLoading || stored.isLoading;

  function start(account: Account, statement: Statement) {
    const { rows, duplicates } = classifyStatement(statement.lines, {
      account, accounts, categories: categories.data ?? [], data, transfers: transfers.data ?? [], stored: stored.data ?? [],
      invoices: calculateCardInvoices(data.cards ?? [], data.transactions, data.commitments),
    });
    setReview({ account, statement, rows, duplicates });
    window.scrollTo(0, 0);
  }

  return (
    <>
      <PageHeader title="Importar extrato"><Button variant="ghost" asChild><Link to="/financeiro">Voltar para Lançar</Link></Button></PageHeader>
      {loading ? <p className="text-muted-foreground">Carregando…</p>
        : done ? <Finished done={done} onUndone={() => { setDone(null); setReview(null); }} />
        : review ? <ReviewList review={review} accounts={accounts} categories={categories.data ?? []} data={data}
            onBack={() => setReview(null)} onDone={(d) => { setDone(d); window.scrollTo(0, 0); }} />
        : <Upload accounts={accounts} onRead={start} />}
    </>
  );
}

// ---------- Enviar ----------

function Upload({ accounts, onRead }: { accounts: Account[]; onRead: (a: Account, s: Statement) => void }) {
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const account = accounts.find((a) => a.id === chosen) ?? accounts.find((a) => a.kind === "corrente") ?? accounts[0];

  async function read(file: File | undefined, secret?: string) {
    if (!file || !account || busy) return;
    setBusy(true);
    setError("");
    try {
      onRead(account, await readStatement(file, todaySaoPaulo(), secret));
    } catch (e) {
      setLocked(e instanceof PasswordNeeded ? file : null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!account) return <p>Cadastre primeiro a conta do extrato em <Link className="text-primary" to="/financeiro" search={{ aba: "contas" }}>Lançar → Contas</Link>.</p>;
  return (
    <div className="max-w-4xl">
      <p className="max-w-[56ch] text-muted-foreground">Envie o arquivo do banco. O Discovery separa gastos, entradas e o que você já tinha cadastrado, e você confere antes de gravar.</p>
      <div className="mt-8 space-y-2.5"><Label>De qual conta é o extrato</Label>
        <Chips label="Conta" options={accounts.map((a) => ({ value: a.id, label: a.name }))} value={account.id} onChange={setChosen} />
        <Link className="text-sm text-primary" to="/financeiro" search={{ aba: "contas" }}>Cadastrar outra conta</Link></div>
      <label className="drop mt-8" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}>
        <b>{busy ? "Lendo o extrato…" : "Solte o extrato aqui"}</b>
        <span>PDF, OFX ou CSV baixado do banco.</span>
        <em className="press">Escolher arquivo</em>
        <input type="file" className="sr-only" accept=".pdf,.ofx,.csv,.txt" disabled={busy} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {error && <p className="mt-4 text-destructive" role="alert">✕ {error}</p>}
      {locked && (
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void read(locked, password); }}>
          <div className="space-y-2"><Label htmlFor="pdf-password">Senha do PDF</Label>
            <Input id="pdf-password" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <Button type="submit" disabled={!password || busy}>Abrir</Button>
        </form>
      )}
      <div className="strip strip-3 mt-9">
        <div><span><strong>Nada é gravado agora</strong>Você vê a lista completa antes de confirmar.</span></div>
        <div><span><strong>Pode repetir o arquivo</strong>O que já entrou é reconhecido e fica de fora.</span></div>
        <div><span><strong>O arquivo não é guardado</strong>Ele é lido no seu aparelho. Só os lançamentos que você confirmar são salvos.</span></div>
      </div>
      <History accounts={accounts} />
    </div>
  );
}

function History({ accounts }: { accounts: Account[] }) {
  const imports = [...(useTable<StatementImport>("statement_imports").data ?? [])].reverse().slice(0, 5);
  if (!imports.length) return null;
  return (
    <section className="mt-12">
      <h2 className="font-display text-2xl">Importações anteriores</h2>
      <ul>{imports.map((i) => (
        <li key={i.id} className="line">
          <span className="grow">{accounts.find((a) => a.id === i.account_id)?.name ?? "Conta arquivada"}, {short(i.period_start)} a {dateBR(i.period_end)}
            <small>{i.lines_count} {i.lines_count === 1 ? "movimento" : "movimentos"}</small></span>
          <UndoButton id={i.id} label="Desfazer" />
        </li>
      ))}</ul>
    </section>
  );
}

function UndoButton({ id, label, onUndone }: { id: string; label: string; onUndone?: () => void }) {
  const { undo } = useStatementImport();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button variant="outline" disabled={undo.isPending}>{label}</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Desfazer esta importação?</AlertDialogTitle>
          <AlertDialogDescription>Os lançamentos que ela criou serão apagados, mesmo os que você editou depois. O que já existia volta a ficar como estava.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Manter</AlertDialogCancel>
          <AlertDialogAction onClick={() => undo.mutate(id, { onSuccess: () => onUndone?.() })}>Desfazer importação</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------- Conferir ----------

type OptionGroup = { label?: string; options: { label: string; choice: Choice }[] };

function ChoiceSelect({ value, groups, onChange, label }: { value: Choice; groups: OptionGroup[]; onChange: (c: Choice) => void; label: string }) {
  return (
    <select className="pick" aria-label={label} value={JSON.stringify(value)} onChange={(e) => onChange(JSON.parse(e.target.value) as Choice)}>
      {groups.filter((g) => g.options.length).map((g, i) => {
        const options = g.options.map((o) => <option key={o.label} value={JSON.stringify(o.choice)}>{o.label}</option>);
        return g.label ? <optgroup key={g.label} label={g.label}>{options}</optgroup> : <optgroup key={i} label="Categoria">{options}</optgroup>;
      })}
    </select>
  );
}

function ReviewList({ review, accounts, categories, data, onBack, onDone }: {
  review: Review; accounts: Account[]; categories: Category[]; data: FinanceData; onBack: () => void; onDone: (d: Done) => void;
}) {
  const { account, statement, rows, duplicates } = review;
  const { save } = useStatementImport();
  const [choices, setChoices] = useState<Record<string, Choice | null>>(() => Object.fromEntries(rows.map((r) => [r.key, r.choice])));
  const [off, setOff] = useState<Set<string>>(new Set());
  const [rejected, setRejected] = useState<Set<string>>(new Set());
  const check = useMemo(() => checkStatement(statement), [statement]);
  const set = (key: string, c: Choice | null) => setChoices((s) => ({ ...s, [key]: c }));
  const toggle = (s: Set<string>, key: string) => { const next = new Set(s); if (!next.delete(key)) next.add(key); return next; };

  const group = (g: ReviewRow["group"]) => rows.filter((r) => r.group === g);
  const [ask, known, out, inn, skipped] = [group("ask"), group("known"), group("out"), group("in"), group("skip")];
  const left = ask.filter((r) => !choices[r.key]);
  const leftPeople = left.filter((r) => r.question?.text === "O que foi isso?");
  const chosen = rows.filter((r) => r.group !== "skip" && !off.has(r.key));
  const total = summarizeReview(chosen.map((r) => ({ line: r.line, choice: choices[r.key] ?? null })));
  const dates = statement.lines.map((l) => l.date).sort();
  const others = accounts.filter((a) => a.id !== account.id);

  const groupsFor = (r: ReviewRow): OptionGroup[] => {
    const mi = monthIndexOf(r.line.date);
    const transfer: OptionGroup = { label: r.line.amount < 0 ? "Foi para outra conta sua" : "Veio de outra conta sua", options: others.map((a) => ({ label: a.name, choice: { do: "account", id: a.id } })) };
    if (r.line.amount > 0) {
      return [
        { label: "Entrada", options: [{ label: "Dinheiro a mais", choice: { do: "income" } }] },
        { label: "Renda já cadastrada", options: [...data.incomes.filter((i) => i.in_budget && incomeAmountInMonth(i, mi) > 0), ...data.recurring.filter((x) => x.kind === "income")]
          .map((i) => ({ label: i.name, choice: { do: "linked", income: i.id } })) },
        transfer,
      ];
    }
    const usedBills = new Set(rows.filter((x) => x.key !== r.key && !off.has(x.key)).map((x) => choices[x.key]).flatMap((c) => (c?.do === "payment" ? [`${c.id}${c.month}`] : [])));
    const bills = calculateMonthlyBalance(data, mi, [], mi).items.filter((i) => i.refId && i.monthKey && !usedBills.has(`${i.refId}${i.monthKey}`) && ["recurring", "commitment", "debt"].includes(i.payType ?? ""));
    return [
      { options: [...categories.filter((c) => c.kind === "expense").map((c) => ({ label: c.name, choice: { do: "expense", category: c.id } as Choice })), { label: "Sem categoria", choice: { do: "expense", category: null } }] },
      { label: "Conta fixa já cadastrada", options: bills.map((i) => ({ label: i.label, choice: { do: "payment", type: i.payType as "recurring", id: i.refId!, month: i.monthKey! } })) },
      transfer,
    ];
  };

  // Categoria criada durante a conferência também aparece nas perguntas.
  const optionsFor = (r: ReviewRow) => {
    const base = r.question!.options;
    if (r.question!.text !== "O que foi isso?") return base;
    const has = new Set(base.map((o) => (o.choice.do === "expense" ? o.choice.category : "")));
    return [...base, ...categories.filter((c) => c.kind === "expense" && !has.has(c.id)).map((c) => ({ label: c.name, choice: { do: "expense", category: c.id } as Choice }))];
  };

  const amount = (r: ReviewRow) => <span className={`font-display whitespace-nowrap text-lg ${r.line.amount > 0 ? "text-good" : ""}`}>{r.line.amount > 0 && "+"}{money(Math.abs(r.line.amount))}</span>;
  const day = (r: ReviewRow) => <span className="w-11 text-sm text-muted-foreground">{short(r.line.date)}</span>;
  const newRow = (r: ReviewRow) => (
    <li key={r.key} className="line st" data-off={off.has(r.key)}>
      <input type="checkbox" checked={!off.has(r.key)} aria-label={`Lançar ${r.title}, ${money(Math.abs(r.line.amount))}`} onChange={() => setOff((s) => toggle(s, r.key))} />
      {day(r)}<span className="grow">{r.title}<small>{r.line.description}</small></span>
      <ChoiceSelect label={`O que é ${r.title}`} value={choices[r.key]!} groups={groupsFor(r)} onChange={(c) => set(r.key, c)} />
      {amount(r)}
    </li>
  );

  function submit() {
    const lines = chosen.map((r) => toPayload(r, choices[r.key]!));
    save.mutate({ account: account.id, lines }, {
      onSuccess: (id) => onDone({ id, account, summary: total, closing: statement.balances.at(-1), hasOlder: chosen.some((r) => r.line.date < account.opening_date) }),
    });
  }

  return (
    <div className="max-w-4xl pb-28">
      <button type="button" className="text-sm text-muted-foreground" onClick={onBack}>← Trocar arquivo</button>
      <h2 className="mt-2 font-display text-4xl font-extralight">Confira o extrato</h2>
      <p className="mt-2 text-muted-foreground">Conta {account.name}, de {short(dates[0]!)} a {dateBR(dates.at(-1))}. Encontrei {statement.lines.length} {statement.lines.length === 1 ? "movimento" : "movimentos"}{duplicates.length > 0 && `, ${duplicates.length} já ${duplicates.length === 1 ? "importado" : "importados"} antes`}.</p>
      {check.status === "ok" && <p className="mt-3 text-sm text-muted-foreground"><span className="text-good">✓</span> Leitura conferida: os movimentos fecham com o saldo do extrato.</p>}
      {check.status === "none" && <p className="mt-3 text-sm text-muted-foreground">O arquivo não traz saldos suficientes para conferir a leitura. Compare a lista com o extrato antes de gravar.</p>}
      {check.status === "mismatch" && <p className="ask mt-4" role="alert"><strong>! A leitura não fecha com o saldo do banco.</strong> Entre {short(check.from)} e {short(check.to)} há {money(Math.abs(check.difference))} de diferença. Algum movimento pode ter ficado de fora ou sido lido errado. Compare esse trecho com o extrato antes de gravar.</p>}

      {ask.length > 0 && (
        <section className="mt-11">
          <h3 className="font-display text-2xl">{left.length ? `Preciso de você em ${left.length}` : <><span className="text-good">✓</span> Suas respostas</>}</h3>
          <p className="text-sm text-muted-foreground">O texto do banco não deixa claro o que foi.{leftPeople.length > 2 && <> <button type="button" className="text-primary" onClick={() => leftPeople.forEach((r) => set(r.key, { do: "expense", category: null }))}>Deixar os que faltam como gasto sem categoria</button></>}</p>
          {ask.map((r) => (
            <div key={r.key} className="ask mt-3">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">{day(r)}<span className="min-w-28 flex-1">{r.title}<small className="block text-xs text-muted-foreground">{r.line.description}</small></span>{amount(r)}</div>
              <p className="mb-2.5 mt-3">{r.question!.text}</p>
              <Chips label={`${r.question!.text} ${r.title}`} options={optionsFor(r).map((o) => ({ value: JSON.stringify(o.choice), label: o.label }))}
                value={choices[r.key] ? JSON.stringify(choices[r.key]) : ""} onChange={(v) => set(r.key, JSON.parse(v) as Choice)} />
            </div>
          ))}
        </section>
      )}

      {known.length > 0 && (
        <section className="mt-11">
          <h3 className="font-display text-2xl">Você já tinha cadastrado</h3>
          <p className="text-sm text-muted-foreground">Só atualiza o que existe, sem contar em dobro.</p>
          <ul>{known.map((r) => {
            const no = rejected.has(r.key);
            return (
              <li key={r.key} className="line st">
                {day(r)}<span className="grow">{r.title}<small>{no ? r.line.description : <><span className="text-good">✓</span> {r.message}</>}</small></span>
                {no && <ChoiceSelect label={`O que é ${r.title}`} value={choices[r.key]!} groups={groupsFor(r)} onChange={(c) => set(r.key, c)} />}
                {amount(r)}
                <button type="button" className="undo text-sm text-primary" onClick={() => { setRejected((s) => toggle(s, r.key)); set(r.key, no ? r.choice : r.fallback); }}>{no ? "Voltar" : "Não é isso"}</button>
              </li>
            );
          })}</ul>
        </section>
      )}

      {out.length > 0 && <section className="mt-11"><h3 className="font-display text-2xl">Gastos novos</h3><p className="text-sm text-muted-foreground">Ao trocar uma categoria, o Discovery lembra dela na próxima vez.</p><div className="mt-3"><NewCategory /></div><ul>{out.map(newRow)}</ul></section>}
      {inn.length > 0 && <section className="mt-11"><h3 className="font-display text-2xl">Entradas novas</h3><p className="text-sm text-muted-foreground">Dinheiro que não faz parte das rendas cadastradas.</p><ul>{inn.map(newRow)}</ul></section>}

      {duplicates.length + skipped.length > 0 && (
        <details className="mt-11 text-sm">
          <summary className="cursor-pointer text-muted-foreground">{duplicates.length + skipped.length} {duplicates.length + skipped.length === 1 ? "fica" : "ficam"} de fora</summary>
          <ul className="opacity-70">
            {duplicates.map((l, i) => <li key={`d${i}`} className="line"><span className="w-11">{short(l.date)}</span><span className="grow">{l.description}<small>Já importado antes.</small></span>{money(Math.abs(l.amount))}</li>)}
            {skipped.map((r) => <li key={r.key} className="line"><span className="w-11">{short(r.line.date)}</span><span className="grow">{r.line.description}<small>{r.message}</small></span>{money(Math.abs(r.line.amount))}</li>)}
          </ul>
        </details>
      )}

      <div className="confirm">
        <p>{chosen.length === 0 ? "Nada novo para gravar." : <>
          <b>{total.expenses} {total.expenses === 1 ? "gasto" : "gastos"}</b> de {money(total.expenseTotal)} · <b>{total.incomes} {total.incomes === 1 ? "entrada" : "entradas"}</b> de {money(total.incomeTotal)} · <b>{total.known} já {total.known === 1 ? "cadastrado" : "cadastrados"}</b>
          {total.transfers > 0 && <> · <b>{total.transfers} {total.transfers === 1 ? "transferência" : "transferências"}</b></>}</>}</p>
        <Button size="lg" disabled={!chosen.length || left.some((r) => !off.has(r.key)) || save.isPending} onClick={submit}>
          {save.isPending ? "Gravando…" : left.length ? `Responda ${left.length} para continuar` : "Gravar"}
        </Button>
      </div>
    </div>
  );
}

// ---------- Pronto ----------

function Finished({ done, onUndone }: { done: Done; onUndone: () => void }) {
  const { data } = useFinance();
  const account = (useTable<Account>("accounts").data ?? []).find((a) => a.id === done.account.id) ?? done.account;
  const paid = useTable<PaidRow>("card_invoices").data ?? [];
  const transfers = useTable<ClassifyContext["transfers"][number]>("transfers", "date").data ?? [];
  const stored = useTable<StoredLine>("statement_lines", "date").data ?? [];
  const { update } = useTableMutations("accounts");
  const { summary, closing } = done;
  const ours = closing && calculateAccountBalances([account], data.transactions, closing.date, [
    ...invoicePaymentsForBalance(calculateCardInvoices(data.cards ?? [], data.transactions, data.commitments), paid), ...statementMovements(stored),
  ], transfers).get(account.id);
  const differs = closing && ours != null && closing.date >= account.opening_date && Math.abs(ours - closing.balance) >= 0.01;

  return (
    <div className="max-w-4xl">
      <h2 className="font-display text-5xl font-extralight">Extrato importado</h2>
      <p className="mt-2 text-muted-foreground">A Missão e os envelopes já estão atualizados.</p>
      <div className="strip strip-3 my-9">
        <div><b>{summary.expenses}</b><span>{summary.expenses === 1 ? "gasto novo" : "gastos novos"}, {money(summary.expenseTotal)}</span></div>
        <div><b>{summary.incomes}</b><span>{summary.incomes === 1 ? "entrada nova" : "entradas novas"}, {money(summary.incomeTotal)}</span></div>
        <div><b>{summary.known + summary.transfers}</b><span>já cadastrados{summary.transfers > 0 && " e transferências"}</span></div>
      </div>
      {done.hasOlder && <p className="max-w-[60ch] text-muted-foreground">O que aconteceu antes de {dateBR(done.account.opening_date)} não mexeu no saldo da conta: já estava no saldo que você informou para esse dia.</p>}
      {differs && (
        <div className="ask mt-6">
          <p>Em {dateBR(closing.date)}, o banco mostra {money(closing.balance)} e o Discovery calcula {money(ours)}.</p>
          <Button className="mt-3" variant="outline" disabled={update.isPending}
            onClick={() => update.mutate({ id: account.id, values: { opening_balance: closing.balance, opening_date: addDays(closing.date, 1) } })}>Usar o saldo do banco</Button>
        </div>
      )}
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button asChild size="lg"><Link to="/dashboard">Ver na Missão</Link></Button>
        <UndoButton id={done.id} label="Desfazer esta importação" onUndone={onUndone} />
      </div>
    </div>
  );
}
