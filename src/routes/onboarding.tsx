import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Check, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/app/MoneyInput";
import { EnvelopeStep } from "@/components/app/EnvelopeStep";
import { NewCategory } from "@/components/app/NewCategory";
import { Orbit } from "@/components/app/Orbit";
import { Chips } from "@/components/app/Segmented";
import { Empty } from "@/components/app/ui";
import { fetchProfile, saveProfile, type Profile } from "@/lib/data/profile";
import { customFields, ensureCategories, fetchSetup, needsGuide } from "@/lib/data/setup";
import { useTable, useTableMutations } from "@/lib/data/tables";
import { useFinance } from "@/lib/data/useFinance";
import { calculateAccountBalances, calculateMonthlyBalance, currentMonthIndex, monthIndexToDate, monthKey, todaySaoPaulo } from "@/lib/finance/engine";
import type { Account, Category, CreditCard, Income, Member, Recurring, Settings } from "@/lib/finance/types";
import { money } from "@/lib/format";
import { formatCpf, formatPhone, isValidCpf, onlyDigits } from "@/lib/masks";
import { CATALOG, FIXED_SUGGESTIONS, isVague, SETUP_STEPS, firstStep } from "@/lib/setup";

export const Route = createFileRoute("/onboarding")({
  ssr: false,
  head: () => ({ meta: [{ title: "Primeiros passos — Discovery" }] }),
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    const profile = await fetchProfile(data.user.id);
    if (!(await needsGuide(data.user.id, profile))) throw redirect({ to: "/dashboard" });
    return { userId: data.user.id, email: data.user.email ?? "", profile };
  },
  component: GuidePage,
});

function GuidePage() {
  const { userId, email, profile } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const qc = useQueryClient();
  const setup = useQuery({ queryKey: ["setup", userId], queryFn: () => fetchSetup(profile), staleTime: Infinity });
  const settings = useTable<Settings>("user_settings");
  const [chosen, setChosen] = useState<number | null>(null);
  if (!setup.data || settings.isLoading) return <main className="grid min-h-screen place-items-center"><Empty>{setup.isError ? "Não foi possível carregar. Recarregue a página." : "Carregando…"}</Empty></main>;

  const step = chosen ?? firstStep(setup.data);
  const go = (n: number) => { setChosen(n); window.scrollTo({ top: 0 }); };
  const leave = async () => { await supabase.auth.signOut(); qc.clear(); navigate({ to: "/auth" }); };
  const finish = async () => {
    try {
      await saveProfile(userId, { onboarding_step: SETUP_STEPS.length, onboarding_completed_at: profile?.onboarding_completed_at ?? new Date().toISOString() });
      qc.removeQueries({ queryKey: ["setup"] });
      await router.invalidate();
      navigate({ to: "/dashboard" });
    } catch (e) {
      toast.error("Não foi possível salvar", { description: (e as Error).message });
    }
  };
  const nav = { back: () => go(step - 1), next: () => go(step + 1) };

  return (
    <main className="mx-auto grid min-h-screen max-w-6xl gap-x-16 px-5 pb-16 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <aside className="pt-6 lg:sticky lg:top-0 lg:h-screen lg:py-12">
        <div className="flex items-center justify-between"><span className="font-medium">Discovery</span>
          <button type="button" className="text-sm text-muted-foreground hover:text-foreground" onClick={leave}>Sair</button></div>
        <div className="mx-auto mt-4 max-w-56 lg:mt-12 lg:max-w-none"><Orbit value={(step / (SETUP_STEPS.length - 1)) * 100} duration={900} /></div>
        <p className="mt-2 text-center text-sm text-muted-foreground lg:hidden">Etapa {step + 1} de {SETUP_STEPS.length}: {SETUP_STEPS[step]}</p>
        <ol className="mt-8 hidden space-y-3 lg:block">
          {SETUP_STEPS.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className={`flex items-center gap-3 ${i === step ? "" : "text-muted-foreground"}`}>
              <span className={`grid size-6 place-items-center rounded-full border text-xs ${i < step ? "border-primary bg-primary text-primary-foreground" : i === step ? "border-primary" : ""}`}>{i < step ? <Check className="size-3" /> : i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      </aside>
      <div key={step} className="view flex flex-col justify-center py-10">
        {step === 0 && <ProfileStep userId={userId} email={email} profile={profile} settings={settings.data?.[0]} next={nav.next} />}
        {step === 1 && <MembersStep defaultName={profile?.name ?? ""} {...nav} />}
        {step === 2 && <IncomeStep {...nav} />}
        {step === 3 && <AccountsStep {...nav} />}
        {step === 4 && <ExpensesStep userId={userId} {...nav} />}
        {step === 5 && <EnvelopesStep userId={userId} {...nav} />}
        {step === 6 && <LaunchStep back={nav.back} finish={finish} />}
      </div>
    </main>
  );
}

type Nav = { back: () => void; next: () => void };

function Intro({ title, children }: { title: string; children: ReactNode }) {
  return <><h1 className="font-display text-4xl sm:text-5xl font-extralight">{title}</h1><p className="mt-3 mb-8 max-w-lg text-muted-foreground">{children}</p></>;
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
}

/** Itens já cadastrados na etapa. */
function Saved({ rows, onRemove }: { rows: { id: string; title: string; sub?: string; value?: string }[]; onRemove: (id: string) => void }) {
  if (rows.length === 0) return null;
  return (
    <ul className="mb-8" aria-label="Já cadastrados">
      {rows.map((r) => (
        <li key={r.id} className="line">
          <span className="dot good" /><span className="grow">{r.title}{r.sub && <small>{r.sub}</small>}</span>
          {r.value && <span className="font-display text-lg">{r.value}</span>}
          <Button type="button" size="icon" variant="ghost" aria-label={`Remover ${r.title}`} onClick={() => { if (confirm(`Remover "${r.title}"?`)) onRemove(r.id); }}><Trash2 /></Button>
        </li>
      ))}
    </ul>
  );
}

/** Erro da etapa e botões. Se houver algo digitado e não adicionado, "Continuar" salva antes de seguir. */
function useStep({ dirty, done, add, next, need }: { dirty: boolean; done: boolean; add: () => Promise<string | null>; next: () => void; need: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (advance: boolean) => {
    if (busy) return;
    setError("");
    if (advance && !dirty) return done ? next() : setError(need);
    setBusy(true);
    try {
      const problem = await add();
      if (problem) setError(problem);
      else if (advance) next();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { error: dirty && error === need ? "" : error, busy, add: () => run(false), advance: () => run(true) };
}

function Footer({ step, back, extra }: { step: ReturnType<typeof useStep>; back?: () => void; extra?: ReactNode }) {
  return (
    <>
      {step.error && <p className="mt-5 text-sm text-destructive" role="alert">{step.error}</p>}
      <div className="mt-10 flex flex-wrap items-center gap-3">
        {back && <Button type="button" variant="ghost" onClick={back}>Voltar</Button>}
        <Button type="button" size="lg" disabled={step.busy} onClick={step.advance}>Continuar</Button>
        {extra}
      </div>
    </>
  );
}

function ProfileStep({ userId, email, profile, settings, next }: { userId: string; email: string; profile: Profile | null; settings: Settings | undefined; next: () => void }) {
  const { update } = useTableMutations("user_settings");
  const [name, setName] = useState(profile?.name ?? "");
  const [whatsapp, setWhatsapp] = useState(formatPhone(profile?.whatsapp ?? profile?.phone ?? ""));
  const [cpf, setCpf] = useState(formatCpf(profile?.cpf ?? ""));
  const [family, setFamily] = useState(settings?.family_name ?? "");
  const step = useStep({
    dirty: true, done: true, next, need: "",
    add: async () => {
      if (name.trim().length < 3) return "Informe seu nome completo.";
      if (onlyDigits(whatsapp).length < 10) return "Informe um WhatsApp com DDD.";
      if (cpf && !isValidCpf(cpf)) return "CPF inválido. Confira os números digitados.";
      if (family.trim().length < 2) return "Dê um nome para a sua família.";
      await saveProfile(userId, { name: name.trim(), whatsapp: onlyDigits(whatsapp), phone: onlyDigits(whatsapp), cpf: onlyDigits(cpf) || null, onboarding_step: 1 });
      if (settings) await update.mutateAsync({ id: settings.id, values: { family_name: family.trim() } });
      return null;
    },
  });
  return (
    <>
      <Intro title="Vamos conhecer você">Em poucos minutos o Discovery mostra para onde vai o seu dinheiro. São seis etapas curtas, e cada uma fica salva.</Intro>
      <div className="max-w-md space-y-5">
        <Field id="name" label="Nome completo"><Input id="name" className="h-11" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field id="family" label="Nome da família"><Input id="family" className="h-11" placeholder="Ex.: Família Silva" value={family} onChange={(e) => setFamily(e.target.value)} /></Field>
        <Field id="whatsapp" label="WhatsApp com DDD"><Input id="whatsapp" type="tel" className="h-11" placeholder="(11) 90000-0000" maxLength={15} value={whatsapp} onChange={(e) => setWhatsapp(formatPhone(e.target.value))} /></Field>
        <Field id="cpf" label="CPF (opcional)"><Input id="cpf" inputMode="numeric" className="h-11" placeholder="000.000.000-00" maxLength={14} value={cpf} onChange={(e) => setCpf(formatCpf(e.target.value))} /></Field>
        <p className="text-sm text-muted-foreground">Conta: {email}</p>
      </div>
      <Footer step={step} />
    </>
  );
}

const ROLES = ["Titular", "Cônjuge", "Filho(a)", "Pai ou mãe", "Outro"].map((v) => ({ value: v, label: v }));

function MembersStep({ defaultName, back, next }: Nav & { defaultName: string }) {
  const { data: members = [], isLoading } = useTable<Member>("family_members");
  const { insert, remove } = useTableMutations("family_members", ["income_sources"]);
  const [typed, setName] = useState<string | null>(null);
  const [typedRole, setRole] = useState<string | null>(null);
  const first = !isLoading && members.length === 0;
  const name = typed ?? (first ? defaultName : "");
  const role = typedRole ?? (first ? "Titular" : "");
  const step = useStep({
    dirty: !!name.trim(), done: members.length > 0, next, need: "Cadastre pelo menos você.",
    add: async () => {
      if (name.trim().length < 2) return "Digite o nome da pessoa.";
      await insert.mutateAsync({ name: name.trim(), role: role || null, in_budget: true });
      setName(null); setRole(null);
      return null;
    },
  });
  return (
    <>
      <Intro title="Quem está na tripulação?">Comece por você e some quem divide a casa e as contas. Na próxima etapa, cada um informa quanto recebe.</Intro>
      <Saved rows={members.map((m) => ({ id: m.id, title: m.name, ...(m.role ? { sub: m.role } : {}) }))} onRemove={(id) => remove.mutate(id)} />
      <form className="max-w-md space-y-5" onSubmit={(e) => { e.preventDefault(); step.add(); }}>
        <Field id="m-name" label={first ? "Seu nome" : "Mais alguém? Digite o nome"}><Input id="m-name" className="h-11" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="space-y-2"><Label>Na família, é</Label><Chips clearable label="Papel" options={ROLES} value={role} onChange={setRole} /></div>
        <Button type="submit" variant="outline" disabled={step.busy}><Plus /> Adicionar pessoa</Button>
      </form>
      <Footer step={step} back={back} />
    </>
  );
}

const INCOME_NAMES = ["Salário", "Pró-labore", "Autônomo", "Aposentadoria", "Aluguel recebido", "Outra renda"].map((v) => ({ value: v, label: v }));
const FREQ = [{ value: "monthly", label: "Por mês" }, { value: "biweekly", label: "Por quinzena" }, { value: "weekly", label: "Por semana" }, { value: "annual", label: "Por ano" }];

const dayOf = (text: string) => (text ? Number(text) : null);
const dayProblem = (text: string) => (text && !(Number(text) >= 1 && Number(text) <= 31) ? "O dia precisa ficar entre 1 e 31." : null);

function DayInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return <Input id={id} inputMode="numeric" className="h-11 w-24" placeholder="Ex.: 5" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 2))} />;
}

function IncomeStep({ back, next }: Nav) {
  const members = useTable<Member>("family_members").data ?? [];
  const incomes = useTable<Income>("income_sources").data ?? [];
  const { insert, remove } = useTableMutations("income_sources");
  const [who, setWho] = useState("");
  const [name, setName] = useState("Salário");
  const [amount, setAmount] = useState<number | null>(null);
  const [frequency, setFrequency] = useState("monthly");
  const [day, setDay] = useState("");
  const member = who || members.find((m) => !incomes.some((i) => i.member_id === m.id))?.id || members[0]?.id || "";
  const step = useStep({
    dirty: amount != null, done: incomes.length > 0, next, need: "Cadastre pelo menos uma renda.",
    add: async () => {
      if (!amount) return "Digite quanto entra.";
      const problem = dayProblem(day);
      if (problem) return problem;
      await insert.mutateAsync({
        name, amount, frequency, pay_day: dayOf(day), member_id: member || null, in_budget: true, active: true,
        start_date: monthIndexToDate(currentMonthIndex()),
      });
      setAmount(null); setDay(""); setWho(""); setName("Salário"); setFrequency("monthly");
      return null;
    },
  });
  return (
    <>
      <Intro title="Quanto entra?">A renda é o combustível da missão: dela saem a meta de guardar e o limite de cada gasto. Use o valor que cai na conta, já com os descontos.</Intro>
      <Saved onRemove={(id) => remove.mutate(id)} rows={incomes.map((i) => ({
        id: i.id, title: i.name, value: money(i.amount),
        sub: [members.find((m) => m.id === i.member_id)?.name, FREQ.find((f) => f.value === i.frequency)?.label.toLowerCase(), i.pay_day && `dia ${i.pay_day}`].filter(Boolean).join(" · "),
      }))} />
      <form className="max-w-xl space-y-6" onSubmit={(e) => { e.preventDefault(); step.add(); }}>
        {members.length > 1 && <div className="space-y-2"><Label>Quem recebe</Label><Chips label="Quem recebe" options={members.map((m) => ({ value: m.id, label: m.name }))} value={member} onChange={setWho} /></div>}
        <div className="space-y-2"><Label>De onde vem</Label><Chips label="De onde vem" options={INCOME_NAMES} value={name} onChange={setName} /></div>
        <Field id="i-amount" label="Valor em reais"><MoneyInput big id="i-amount" value={amount} onChange={setAmount} /></Field>
        <div className="space-y-2"><Label>Recebe esse valor</Label><Chips label="Frequência" options={FREQ} value={frequency} onChange={setFrequency} /></div>
        <Field id="i-day" label="Dia do mês em que cai (opcional)"><DayInput id="i-day" value={day} onChange={setDay} /></Field>
        <Button type="submit" variant="outline" disabled={step.busy}><Plus /> Adicionar renda</Button>
      </form>
      <Footer step={step} back={back} />
    </>
  );
}

const ACCOUNT_KINDS = [{ value: "corrente", label: "Conta corrente" }, { value: "poupanca", label: "Poupança" }, { value: "carteira", label: "Dinheiro na carteira" }, { value: "investimento", label: "Investimento" }, { value: "cartao", label: "Cartão de crédito" }];

function AccountsStep({ back, next }: Nav) {
  const accounts = useTable<Account>("accounts").data ?? [];
  const cards = useTable<CreditCard>("credit_cards").data ?? [];
  const account = useTableMutations("accounts");
  const card = useTableMutations("credit_cards");
  const [kind, setKind] = useState("corrente");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [closing, setClosing] = useState("");
  const [due, setDue] = useState("");
  const isCard = kind === "cartao";
  const step = useStep({
    dirty: !!name.trim() || amount != null, done: accounts.length > 0, next,
    need: "Cadastre pelo menos uma conta. Se só usa dinheiro vivo, escolha “Dinheiro na carteira”.",
    add: async () => {
      if (!name.trim()) return isCard ? "Dê um nome ao cartão." : "Dê um nome à conta.";
      if (isCard) {
        if (!closing || !due) return "Informe o dia em que a fatura fecha e o dia em que vence.";
        const problem = dayProblem(closing) ?? dayProblem(due);
        if (problem) return problem;
        await card.insert.mutateAsync({ name: name.trim(), credit_limit: amount ?? 0, closing_day: dayOf(closing), due_day: dayOf(due) });
      } else {
        if (amount == null) return "Informe o saldo de hoje. Pode ser zero.";
        await account.insert.mutateAsync({ name: name.trim(), kind, opening_balance: amount, opening_date: todaySaoPaulo() });
      }
      setName(""); setAmount(null); setClosing(""); setDue(""); setKind("corrente");
      return null;
    },
  });
  return (
    <>
      <Intro title="Onde está o dinheiro?">Abra o app do banco e copie o saldo de agora. Daqui em diante o Discovery calcula os próximos, a cada gasto e recebimento. Inclua também os cartões que você usa.</Intro>
      <Saved onRemove={(id) => account.remove.mutate(id)} rows={accounts.map((a) => ({ id: a.id, title: a.name, sub: ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label ?? a.kind, value: money(a.opening_balance) }))} />
      <Saved onRemove={(id) => card.remove.mutate(id)} rows={cards.map((c) => ({ id: c.id, title: c.name, sub: `Cartão · fecha dia ${c.closing_day ?? "—"} · vence dia ${c.due_day ?? "—"}` }))} />
      <form className="max-w-xl space-y-6" onSubmit={(e) => { e.preventDefault(); step.add(); }}>
        <div className="space-y-2"><Label>Tipo</Label><Chips label="Tipo" options={ACCOUNT_KINDS} value={kind} onChange={(v) => { setKind(v); if (v === "carteira" && !name) setName("Carteira"); }} /></div>
        <Field id="a-name" label={isCard ? "Nome do cartão" : "Banco ou apelido"}><Input id="a-name" className="h-11 max-w-md" placeholder={isCard ? "Ex.: cartão do mercado" : "Ex.: Itaú"} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field id="a-amount" label={isCard ? "Limite em reais (opcional)" : "Saldo de hoje em reais"}><MoneyInput key={String(isCard)} big allowNegative={!isCard} id="a-amount" value={amount} onChange={setAmount} /></Field>
        {isCard && (
          <div className="flex gap-6">
            <Field id="a-closing" label="Dia em que fecha"><DayInput id="a-closing" value={closing} onChange={setClosing} /></Field>
            <Field id="a-due" label="Dia em que vence"><DayInput id="a-due" value={due} onChange={setDue} /></Field>
          </div>
        )}
        <Button type="submit" variant="outline" disabled={step.busy}><Plus /> {isCard ? "Adicionar cartão" : "Adicionar conta"}</Button>
      </form>
      <Footer step={step} back={back} />
    </>
  );
}

/** Marca uma categoria do catálogo que ainda não foi criada. */
const ADD = "nova:";

function ExpensesStep({ userId, back, next }: Nav & { userId: string }) {
  const { data } = useFinance();
  const recurring = useTable<Recurring>("recurring_transactions").data ?? [];
  const rows = recurring.filter((r) => r.kind === "expense");
  const { insert, remove } = useTableMutations("recurring_transactions", ["categories", "obligation_payments"]);
  const payments = useTableMutations("obligation_payments");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [day, setDay] = useState("");
  const [paidChoice, setPaid] = useState<string | null>(null);
  const [skipping, setSkipping] = useState(false);
  const today = todaySaoPaulo();
  const passed = !!day && Number(day) <= Number(today.slice(8, 10));
  const paid = paidChoice ?? "sim";
  const others = data.commitments.length + data.debts.length;
  const categories = (useTable<Category>("categories").data ?? []).filter((c) => c.kind === "expense" && !isVague(c.name));
  const newCategory = useTableMutations("categories");
  const [showAll, setShowAll] = useState(false);
  const [pickedCategory, setCategory] = useState("");
  const suggested = FIXED_SUGGESTIONS.find((s) => s.name === name.trim())?.category;
  const category = pickedCategory || (categories.find((c) => c.name === suggested)?.id ?? (suggested ? `${ADD}${suggested}` : ""));
  // Categorias do catálogo que a família ainda não tem: são criadas só se escolhidas.
  const extra = CATALOG.filter((k) => !categories.some((c) => c.name === k.name));
  const extraShown = extra.filter((k) => showAll || `${ADD}${k.name}` === category);
  const qc = useQueryClient();
  // As categorias iniciais precisam existir antes de a pessoa escolher ou criar outra.
  useEffect(() => {
    ensureCategories().then(() => qc.invalidateQueries({ queryKey: ["categories"] }), (e: Error) => toast.error("Não foi possível carregar as categorias", { description: e.message }));
  }, [qc]);
  const step = useStep({
    dirty: !!name.trim() || amount != null, done: recurring.length + others > 0, next, need: "Cadastre pelo menos uma despesa fixa, ou avise que não tem nenhuma.",
    add: async () => {
      if (!name.trim()) return "Escolha ou digite o nome da despesa.";
      if (!amount) return "Digite o valor. Se varia, use a média.";
      if (!day) return "Informe o dia do vencimento.";
      const problem = dayProblem(day);
      if (problem) return problem;
      if (!category) return "Escolha a categoria, ou crie uma nova.";
      const mi = currentMonthIndex();
      const categoryId = category.startsWith(ADD) ? ((await newCategory.insert.mutateAsync({ name: category.slice(ADD.length), kind: "expense" })) as { id: string }).id : category;
      const row = (await insert.mutateAsync({
        name: name.trim(), amount, kind: "expense", day_of_month: Number(day), start_date: monthIndexToDate(mi),
        category_id: categoryId,
      })) as { id: string };
      // Limpa antes de marcar como paga: se a marcação falhar, repetir não duplica a despesa.
      const wasPaid = passed && paid === "sim";
      setName(""); setAmount(null); setDay(""); setPaid(null); setCategory("");
      if (wasPaid) await payments.insert.mutateAsync({ source_type: "recurring", source_id: row.id, month_key: monthKey(mi) });
      return null;
    },
  });
  const skip = async () => {
    setSkipping(true);
    try {
      await ensureCategories();
      const profile = await fetchProfile(userId);
      await saveProfile(userId, { custom_fields: { ...customFields(profile), sem_despesa_fixa: true } });
      next();
    } catch (e) {
      toast.error("Não foi possível salvar", { description: (e as Error).message });
    } finally {
      setSkipping(false);
    }
  };
  const options = FIXED_SUGGESTIONS.filter((s) => !rows.some((r) => r.name === s.name)).map((s) => ({ value: s.name, label: s.name }));
  return (
    <>
      <Intro title="O que sai todo mês?">Cadastre as contas que se repetem. Mercado, combustível e outros gastos do dia a dia você lança depois, quando acontecerem.</Intro>
      <Saved onRemove={(id) => remove.mutate(id)} rows={rows.map((r) => ({ id: r.id, title: r.name, value: money(r.amount), ...(r.day_of_month ? { sub: `vence dia ${r.day_of_month}` } : {}) }))} />
      <form className="max-w-xl space-y-6" onSubmit={(e) => { e.preventDefault(); step.add(); }}>
        <div className="space-y-2"><Label>Escolha uma</Label><Chips clearable label="Sugestões" options={options} value={name} onChange={setName} /></div>
        <Field id="e-name" label="Ou digite o nome"><Input id="e-name" className="h-11 max-w-md" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="space-y-2"><Label>Categoria</Label>
          <Chips label="Categoria" options={[...categories.map((c) => ({ value: c.id, label: c.name })), ...extraShown.map((k) => ({ value: `${ADD}${k.name}`, label: k.name }))]} value={category} onChange={setCategory} />
          <div className="flex flex-wrap items-center gap-2">{extraShown.length < extra.length && <button type="button" className="chip press" onClick={() => setShowAll(true)}>Ver mais categorias</button>}<NewCategory onCreated={setCategory} /></div></div>
        <Field id="e-amount" label="Valor em reais" hint="Se varia, como a conta de luz, use a média."><MoneyInput big id="e-amount" value={amount} onChange={setAmount} /></Field>
        <Field id="e-day" label="Dia do vencimento"><DayInput id="e-day" value={day} onChange={setDay} /></Field>
        {passed && <div className="space-y-2"><Label>A deste mês já foi paga?</Label><Chips label="Já foi paga" options={[{ value: "sim", label: "Sim" }, { value: "nao", label: "Ainda não" }]} value={paid} onChange={setPaid} /></div>}
        <Button type="submit" variant="outline" disabled={step.busy}><Plus /> Adicionar despesa</Button>
      </form>
      <Footer step={step} back={back} extra={rows.length === 0 && others === 0 && <Button type="button" variant="ghost" disabled={skipping} onClick={skip}>Não tenho despesa fixa</Button>} />
    </>
  );
}

function EnvelopesStep({ userId, back, next }: Nav & { userId: string }) {
  const { data, isLoading } = useFinance();
  const categories = useTable<Category>("categories");
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  // Quem chega direto a esta etapa pode ainda não ter as categorias essenciais.
  useEffect(() => {
    ensureCategories().then(() => qc.invalidateQueries({ queryKey: ["categories"] })).then(() => setReady(true), (e: Error) => toast.error("Não foi possível carregar as categorias", { description: e.message }));
  }, [qc]);
  if (isLoading || !ready || !categories.data) return <Empty>Carregando…</Empty>;
  return <EnvelopeStep data={data} categories={categories.data} back={back} next={async () => {
    const profile = await fetchProfile(userId);
    await saveProfile(userId, { custom_fields: { ...customFields(profile), envelopes_definidos: true } });
    next();
  }} />;
}

function LaunchStep({ back, finish }: { back: () => void; finish: () => Promise<void> }) {
  const { data, isLoading } = useFinance();
  const accounts = useTable<Account>("accounts").data ?? [];
  const [busy, setBusy] = useState(false);
  if (isLoading) return <Empty>Carregando…</Empty>;
  const mi = currentMonthIndex();
  const month = calculateMonthlyBalance(data, mi, [], mi);
  const cash = [...calculateAccountBalances(accounts, data.transactions).values()].reduce((s, v) => s + v, 0);
  return (
    <>
      <Intro title="Tudo pronto para decolar">Este é o retrato da sua família agora. A partir daqui, basta lançar os gastos conforme acontecem.</Intro>
      <div className="strip strip-2">
        <div><span>Entra no mês</span><b>{money(month.income)}</b></div>
        <div><span>Sai em contas fixas</span><b>{money(month.expense)}</b></div>
        <div><span>Nas contas hoje</span><b>{money(cash)}</b></div>
        <div><span>Meta de guardar</span><b>{money(month.target)}</b><small>{month.targetPct}% da renda</small></div>
      </div>
      <p className="mt-6 max-w-lg text-muted-foreground">
        {month.balance < 0 ? `As contas fixas passam da renda em ${money(-month.balance)}. O Plano mostra onde ajustar.` : `Sobram ${money(month.balance)} para os gastos do dia a dia e para guardar.`}
      </p>
      <div className="mt-10 flex items-center gap-3">
        <Button type="button" variant="ghost" onClick={back}>Voltar</Button>
        <Button type="button" size="lg" disabled={busy} onClick={async () => { setBusy(true); await finish(); setBusy(false); }}>Ir para a Missão</Button>
      </div>
    </>
  );
}
