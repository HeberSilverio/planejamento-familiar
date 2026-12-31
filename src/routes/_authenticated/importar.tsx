import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/app/ui";
import { AskList, ChoiceSelect, LeftOut, plural, short, useUsefulCategories, type Choices, type OptionGroup } from "@/components/app/ImportParts";
import { InvoiceFinished, InvoiceReview, type InvoiceDone } from "@/components/app/ImportInvoice";
import { Chips } from "@/components/app/Segmented";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMyProfile } from "@/lib/data/profile";
import { useStatementImport } from "@/lib/data/statement";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { useFinance } from "@/lib/data/useFinance";
import {
  addDays, calculateAccountBalances, calculateCardInvoices, calculateMonthlyBalance, incomeAmountInMonth, invoicePaymentsForBalance,
  monthIndexOf, monthLabel, statementMovements, todaySaoPaulo,
} from "@/lib/finance/engine";
import type { Account, Category, CreditCard, FinanceData, StatementImport, StoredLine } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";
import { NOT_INCOME, answered, twinInvoice, classifyStatement, summarizeReview, toPayload, type Choice, type ClassifyContext, type ReviewRow } from "@/lib/statement/classify";
import { checkStatement, type Checkpoint, type Statement, type StatementLine } from "@/lib/statement/parse";
import type { InvoiceFile } from "@/lib/statement/invoice";
import { PasswordNeeded, readInvoice, readStatement } from "@/lib/statement/read";

export const Route = createFileRoute("/_authenticated/importar")({
  validateSearch: (s: Record<string, unknown>): { tipo?: "fatura" } => (s["tipo"] === "fatura" ? { tipo: "fatura" } : {}),
  head: () => ({ meta: [{ title: "Importar — Discovery" }, { name: "description", content: "Envie o extrato da conta ou a fatura do cartão e confira os lançamentos antes de gravar." }] }),
  component: Page,
});

type Review = { account: Account; statement: Statement; rows: ReviewRow[]; duplicates: StatementLine[] };
type Done = { id: string; account: Account; summary: ReturnType<typeof summarizeReview>; closing: Checkpoint | undefined; hasOlder: boolean };
type PaidRow = { id: string; credit_card_id: string; reference_month: string; paid_on: string | null; account_id: string | null; paid_amount: number | null };

function Page() {
  const { data, isLoading } = useFinance();
  const accountsQuery = useTable<Account>("accounts");
  const categories = useTable<Category>("categories");
  const transfers = useTable<ClassifyContext["transfers"][number]>("transfers", "date");
  const stored = useTable<StoredLine>("statement_lines", "date");
  const [review, setReview] = useState<Review | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [invoice, setInvoice] = useState<InvoiceFile | null>(null);
  const [invoiceDone, setInvoiceDone] = useState<InvoiceDone | null>(null);
  const imports = useTable<StatementImport>("statement_imports");
  const profile = useMyProfile();
  const members = useTable<{ id: string; name: string }>("family_members");
  const cards = data.cards ?? [];
  // Rolar para o começo a cada etapa.
  const stage = [done, review, invoiceDone, invoice].map(Boolean).join();
  useEffect(() => { window.scrollTo(0, 0); }, [stage]);
  const accounts = useMemo(() => (accountsQuery.data ?? []).filter((a) => !a.archived), [accountsQuery.data]);
  const loading = isLoading || accountsQuery.isLoading || categories.isLoading || transfers.isLoading || stored.isLoading || profile.isLoading || members.isLoading;

  function start(account: Account, statement: Statement) {
    const { rows, duplicates } = classifyStatement(statement.lines, {
      account, accounts, categories: categories.data ?? [], data, transfers: transfers.data ?? [], stored: stored.data ?? [], family: [profile.data?.name ?? "", ...(members.data ?? []).map((m) => m.name)],
      invoices: calculateCardInvoices(data.cards ?? [], data.transactions, data.commitments, undefined, data.cardPayments),
    });
    setReview({ account, statement, rows, duplicates });
  }

  return (
    <>
      <PageHeader title="Importar"><Button variant="ghost" asChild><Link to="/financeiro">Voltar para Lançar</Link></Button></PageHeader>
      {loading ? <p className="text-muted-foreground">Carregando…</p>
        : invoiceDone ? <InvoiceFinished done={{ ...invoiceDone, card: invoiceDone.card || (imports.data?.find((i) => i.id === invoiceDone.id)?.credit_card_id ?? "") }}
            undo={<UndoButton id={invoiceDone.id} label="Desfazer esta importação" onUndone={() => { setInvoiceDone(null); setInvoice(null); }} />} />
        : invoice ? <InvoiceReview file={invoice} cards={cards} categories={categories.data ?? []} data={data} stored={stored.data ?? []}
            onBack={() => setInvoice(null)} onDone={setInvoiceDone} />
        : done ? <Finished done={done} onUndone={() => { setDone(null); setReview(null); }} />
        : review ? <ReviewList review={review} accounts={accounts} data={data}
            onBack={() => setReview(null)} onDone={setDone} />
        : <Upload accounts={accounts} cards={cards} onRead={start} onInvoice={setInvoice} />}
    </>
  );
}

// ---------- Enviar ----------

const KINDS = [{ value: "extrato", label: "Extrato da conta" }, { value: "fatura", label: "Fatura do cartão" }];

function Upload({ accounts, cards, onRead, onInvoice }: {
  accounts: Account[]; cards: CreditCard[]; onRead: (a: Account, s: Statement) => void; onInvoice: (f: InvoiceFile) => void;
}) {
  const [isInvoice, setIsInvoice] = useState(Route.useSearch().tipo === "fatura");
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const account = accounts.find((a) => a.id === chosen) ?? accounts.find((a) => a.kind === "corrente") ?? accounts[0];

  async function read(file: File | undefined, secret?: string) {
    if (!file || busy || (!isInvoice && !account)) return;
    setBusy(true);
    setError("");
    try {
      if (isInvoice) onInvoice(await readInvoice(file, todaySaoPaulo(), secret));
      else onRead(account!, await readStatement(file, todaySaoPaulo(), secret));
    } catch (e) {
      setLocked(e instanceof PasswordNeeded ? file : null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-4xl">
      <p className="max-w-[56ch] text-muted-foreground">Envie o arquivo do banco. O Discovery separa os gastos e o que você já tinha cadastrado, e você confere tudo antes de gravar.</p>
      <div className="mt-8 space-y-2.5"><Label>O que você vai importar</Label>
        <Chips label="O que importar" options={KINDS} value={isInvoice ? "fatura" : "extrato"} onChange={(v) => { setError(""); setLocked(null); setIsInvoice(v === "fatura"); }} /></div>
      {!isInvoice && (
        <div className="mt-6 space-y-2.5"><Label>De qual conta</Label>
          <Chips label="Conta" options={accounts.map((a) => ({ value: a.id, label: a.name }))} value={account?.id ?? ""} onChange={setChosen} />
          <Link className="text-sm text-primary" to="/financeiro" search={{ aba: "contas" }}>{account ? "Cadastrar outra conta" : "Cadastre primeiro a conta do extrato"}</Link></div>
      )}
      <label className="drop mt-8" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}>
        <b>{busy ? "Lendo o arquivo…" : isInvoice ? "Solte a fatura aqui" : "Solte o extrato aqui"}</b>
        <span>PDF, OFX ou CSV baixado do banco.</span>
        <em className="press">Escolher arquivo</em>
        <input type="file" className="sr-only" accept=".pdf,.ofx,.csv,.txt" disabled={busy || (!isInvoice && !account)} onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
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
      <History accounts={accounts} cards={cards} />
    </div>
  );
}

/** Importações de cartões diferentes com as mesmas compras: o mesmo arquivo entrou nos dois. */
function useTwins(imports: StatementImport[]) {
  const stored = useTable<StoredLine>("statement_lines", "date").data ?? [];
  return new Map(imports.filter((i) => i.credit_card_id).map((i) => [i.id, twinInvoice(stored.filter((l) => l.import_id === i.id), stored, i.credit_card_id)]));
}

function History({ accounts, cards }: { accounts: Account[]; cards: CreditCard[] }) {
  const imports = [...(useTable<StatementImport>("statement_imports").data ?? [])].reverse().slice(0, 8);
  const slot = (i: StatementImport) => `${i.credit_card_id}|${i.invoice_month}`;
  const twice = (i: StatementImport) => !!i.credit_card_id && imports.filter((x) => slot(x) === slot(i)).length > 1;
  const twins = useTwins(imports);
  if (!imports.length) return null;
  return (
    <section className="mt-12">
      <h2 className="font-display text-2xl">Importações anteriores</h2>
      <ul>{imports.map((i) => (
        <li key={i.id} className="line">
          <span className="grow">{i.credit_card_id
            ? <>Fatura {cards.find((c) => c.id === i.credit_card_id)?.name ?? "do cartão"}, {monthLabel(monthIndexOf(`${i.invoice_month}-01`), true)}</>
            : <>{accounts.find((a) => a.id === i.account_id)?.name ?? "Conta arquivada"}, {short(i.period_start)} a {dateBR(i.period_end)}</>}
            <small>{i.credit_card_id ? plural(i.lines_count, "compra", "compras") : plural(i.lines_count, "movimento", "movimentos")}, importada em {new Date(i.created_at).toLocaleDateString("pt-BR")}
              {twice(i) && <span className="block text-warn">! Há duas importações neste cartão no mesmo mês. Se uma é de outro cartão, desfaça e importe de novo.</span>}
              {twins.get(i.id) && <span className="block text-warn">! As mesmas compras também estão em {cards.find((c) => c.id === twins.get(i.id))?.name ?? "outro cartão"}. O arquivo pode ter sido enviado duas vezes: desfaça a que estiver errada.</span>}</small></span>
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
          <AlertDialogDescription>Os lançamentos que ela criou serão apagados, mesmo os que você editou depois. O que já existia volta a ficar como estava. O cartão criado pela fatura sai junto, se nada mais usar ele.</AlertDialogDescription>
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

function ReviewList({ review, accounts, data, onBack, onDone }: {
  review: Review; accounts: Account[]; data: FinanceData; onBack: () => void; onDone: (d: Done) => void;
}) {
  const { account, statement, rows, duplicates } = review;
  const { save } = useStatementImport();
  const [choices, setChoices] = useState<Choices>(() => Object.fromEntries(rows.map((r) => [r.key, r.choice])));
  const [off, setOff] = useState<Set<string>>(new Set());
  const [rejected, setRejected] = useState<Set<string>>(new Set());
  const check = useMemo(() => checkStatement(statement), [statement]);
  const set = (key: string, c: Choice | null) => setChoices((s) => ({ ...s, [key]: c }));
  const toggle = (s: Set<string>, key: string) => { const next = new Set(s); if (!next.delete(key)) next.add(key); return next; };

  const group = (g: ReviewRow["group"]) => rows.filter((r) => r.group === g);
  const [ask, known, out, inn, skipped] = [group("ask"), group("known"), group("out"), group("in"), group("skip")];
  const chosen = rows.filter((r) => r.group !== "skip" && !off.has(r.key));
  // Perguntas do mesmo lugar contam uma vez.
  const left = new Set(chosen.filter((r) => !answered(choices[r.key])).map((r) => (r.question?.category ? r.merchantKey : r.key))).size;
  const useful = useUsefulCategories();
  const total = summarizeReview(chosen.map((r) => ({ line: r.line, choice: choices[r.key] ?? null })));
  const dates = statement.lines.map((l) => l.date).sort();
  const others = accounts.filter((a) => a.id !== account.id);

  const groupsFor = (r: ReviewRow): OptionGroup[] => {
    const mi = monthIndexOf(r.line.date);
    const transfer: OptionGroup = { label: r.line.amount < 0 ? "Foi para outra conta sua" : "Veio de outra conta sua", options: others.map((a) => ({ label: a.name, choice: { do: "account", id: a.id } })) };
    if (r.line.amount > 0) {
      return [
        { label: "Entrada", options: [{ label: "Dinheiro a mais", choice: { do: "income" } }, { label: "Não é renda (devolução, acerto)", choice: NOT_INCOME }] },
        { label: "Renda já cadastrada", options: [...data.incomes.filter((i) => i.in_budget && incomeAmountInMonth(i, mi) > 0), ...data.recurring.filter((x) => x.kind === "income")]
          .map((i) => ({ label: i.name, choice: { do: "linked", income: i.id } })) },
        transfer,
      ];
    }
    const usedBills = new Set(rows.filter((x) => x.key !== r.key && !off.has(x.key)).map((x) => choices[x.key]).flatMap((c) => (c?.do === "payment" ? [`${c.id}${c.month}`] : [])));
    const bills = calculateMonthlyBalance(data, mi, [], mi).items.filter((i) => i.refId && i.monthKey && !usedBills.has(`${i.refId}${i.monthKey}`) && ["recurring", "commitment", "debt"].includes(i.payType ?? ""));
    return [
      { options: useful.map((c) => ({ label: c.name, choice: { do: "expense", category: c.id } })) },
      { label: "Conta fixa já cadastrada", options: bills.map((i) => ({ label: i.label, choice: { do: "payment", type: i.payType as "recurring", id: i.refId!, month: i.monthKey! } })) },
      { label: "Fora da conta do mês", options: [{ label: "Não é gasto (acerto, repasse)", choice: NOT_INCOME }] },
      transfer,
    ];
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
    <div className="max-w-4xl pb-40 sm:pb-28">
      <button type="button" className="text-sm text-muted-foreground" onClick={onBack}>← Trocar arquivo</button>
      <h2 className="mt-2 font-display text-4xl font-extralight">Confira o extrato</h2>
      <p className="mt-2 text-muted-foreground">Conta {account.name}, de {short(dates[0]!)} a {dateBR(dates.at(-1))}. Encontrei {statement.lines.length} {statement.lines.length === 1 ? "movimento" : "movimentos"}{duplicates.length > 0 && `, ${duplicates.length} já ${duplicates.length === 1 ? "importado" : "importados"} antes`}.</p>
      {check.status === "ok" && <p className="mt-3 text-sm text-muted-foreground"><span className="text-good">✓</span> Leitura conferida: os movimentos fecham com o saldo do extrato.</p>}
      {check.status === "none" && <p className="mt-3 text-sm text-muted-foreground">O arquivo não traz saldos suficientes para conferir a leitura. Compare a lista com o extrato antes de gravar.</p>}
      {check.status === "mismatch" && <p className="ask mt-4" role="alert"><strong>! A leitura não fecha com o saldo do banco.</strong> Entre {short(check.from)} e {short(check.to)} há {money(Math.abs(check.difference))} de diferença. Algum movimento pode ter ficado de fora ou sido lido errado. Compare esse trecho com o extrato antes de gravar.</p>}

      <AskList rows={ask} choices={choices} onChoose={(keys, c) => keys.forEach((k) => set(k, c))} />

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

      {out.length > 0 && <section className="mt-11"><h3 className="font-display text-2xl">Gastos novos</h3><p className="text-sm text-muted-foreground">Ao trocar uma categoria, o Discovery lembra dela na próxima vez.</p><ul>{out.map(newRow)}</ul></section>}
      {inn.length > 0 && <section className="mt-11"><h3 className="font-display text-2xl">Entradas novas</h3><p className="text-sm text-muted-foreground">Somam na receita do mês. Se for devolução, vaquinha ou acerto, troque para “Não é renda”.</p><ul>{inn.map(newRow)}</ul></section>}

      <LeftOut duplicates={duplicates} skipped={skipped} />

      <div className="confirm">
        <p>{chosen.length === 0 ? "Nada novo para gravar." : <>
          <b>{total.expenses} {total.expenses === 1 ? "gasto" : "gastos"}</b> de {money(total.expenseTotal)} · <b>{total.incomes} {total.incomes === 1 ? "entrada" : "entradas"}</b> de {money(total.incomeTotal)} · <b>{total.known} já {total.known === 1 ? "cadastrado" : "cadastrados"}</b>
          {total.transfers > 0 && <> · <b>{total.transfers} {total.transfers === 1 ? "transferência" : "transferências"}</b></>}</>}</p>
        <Button size="lg" disabled={!chosen.length || left > 0 || save.isPending} onClick={submit}>
          {save.isPending ? "Gravando…" : left ? `Responda ${left} para continuar` : "Gravar"}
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
    ...invoicePaymentsForBalance(calculateCardInvoices(data.cards ?? [], data.transactions, data.commitments, undefined, paid), paid), ...statementMovements(stored),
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
