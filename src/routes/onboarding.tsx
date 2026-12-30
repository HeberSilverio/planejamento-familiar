import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchProfile, saveProfile } from "@/lib/data/profile";
import { formatCpf, formatPhone, isValidCpf, onlyDigits } from "@/lib/masks";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Primeiros passos — Discovery" }] }),
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    const profile = await fetchProfile(data.user.id);
    if (profile?.onboarding_completed_at) throw redirect({ to: "/dashboard" });
  },
  component: OnboardingPage,
});

const STEPS = ["Seus dados", "Sua família", "Pronto"] as const;

function OnboardingPage() {
  const navigate = useNavigate();
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", whatsapp: "", cpf: "", familyName: "" });

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        navigate({ to: "/auth" });
        return;
      }
      const profile = await fetchProfile(data.user.id);
      const settings = await supabase.from("user_settings").select("family_name").eq("user_id", data.user.id).maybeSingle();
      setUserId(data.user.id);
      setEmail(profile?.email ?? data.user.email ?? "");
      setStep(Math.min(profile?.onboarding_step ?? 0, 2));
      setForm({
        name: profile?.name ?? "",
        whatsapp: formatPhone(profile?.whatsapp ?? profile?.phone ?? ""),
        cpf: formatCpf(profile?.cpf ?? ""),
        familyName: (settings.data?.family_name as string | undefined) ?? "",
      });
    })();
  }, [navigate]);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function next() {
    if (!userId) return;
    setBusy(true);
    try {
      if (step === 0) {
        if (form.name.trim().length < 3) { toast.error("Informe seu nome completo"); return; }
        if (onlyDigits(form.whatsapp).length < 10) { toast.error("Informe um WhatsApp com DDD"); return; }
        const cpf = onlyDigits(form.cpf);
        if (cpf && !isValidCpf(cpf)) { toast.error("CPF inválido. Confira os números digitados"); return; }
        await saveProfile(userId, {
          name: form.name.trim(),
          whatsapp: onlyDigits(form.whatsapp),
          phone: onlyDigits(form.whatsapp),
          cpf: cpf || null,
          onboarding_step: 1,
        });
      }

      if (step === 1) {
        if (form.familyName.trim().length < 2) { toast.error("Dê um nome para a sua família"); return; }
        await supabase.from("user_settings").update({ family_name: form.familyName.trim() }).eq("user_id", userId);
        // Primeiro integrante: o próprio titular, se a família ainda não tiver ninguém.
        const members = await supabase.from("family_members").select("id").limit(1);
        if (!members.error && (members.data?.length ?? 0) === 0) {
          await supabase.from("family_members").insert({
            name: form.name.trim(),
            role: "Titular",
            in_budget: true,
          });
        }
        await saveProfile(userId, { onboarding_step: 2 });
      }

      if (step === 2) {
        await saveProfile(userId, { onboarding_step: 3, onboarding_completed_at: new Date().toISOString() });
        toast.success("Tudo certo! Vamos começar.");
        navigate({ to: "/dashboard" });
        return;
      }
      setStep((s) => s + 1);
    } catch (e) {
      toast.error("Não foi possível salvar", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="glass w-full max-w-lg p-8 rise">
        <ol className="flex items-center gap-2 text-xs">
          {STEPS.map((label, i) => (
            <li key={label} className="flex items-center gap-2">
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full border ${
                  i < step ? "bg-primary text-primary-foreground border-primary" : i === step ? "border-primary text-primary" : "text-muted-foreground"
                }`}
              >
                {i < step ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <span className={i === step ? "font-semibold" : "text-muted-foreground"}>{label}</span>
              {i < STEPS.length - 1 && <span className="mx-1 text-muted-foreground">—</span>}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <section className="mt-8 space-y-4">
            <h1 className="font-display text-2xl font-extrabold tracking-tight">Vamos conhecer você</h1>
            <p className="text-sm text-muted-foreground">Esses dados identificam sua conta e aparecem nos seus relatórios.</p>
            <Field id="name" label="Nome completo">
              <Input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field id="email" label="E-mail (não pode ser alterado aqui)">
              <Input id="email" value={email} disabled />
            </Field>
            <Field id="whatsapp" label="WhatsApp (com DDD)">
              <Input id="whatsapp" type="tel" inputMode="tel" placeholder="(11) 90000-0000" maxLength={15} value={form.whatsapp} onChange={(e) => set("whatsapp", formatPhone(e.target.value))} />
            </Field>
            <Field id="cpf" label="CPF (opcional)">
              <Input id="cpf" inputMode="numeric" placeholder="000.000.000-00" maxLength={14} value={form.cpf} onChange={(e) => set("cpf", formatCpf(e.target.value))} />
            </Field>
          </section>
        )}

        {step === 1 && (
          <section className="mt-8 space-y-4">
            <h1 className="font-display text-2xl font-extrabold tracking-tight">Sua família</h1>
            <p className="text-sm text-muted-foreground">
              Cada conta representa uma família. Você poderá cadastrar os demais integrantes, rendas e contas depois.
            </p>
            <Field id="familyName" label="Nome da família">
              <Input id="familyName" placeholder="Ex.: Família Silva" value={form.familyName} onChange={(e) => set("familyName", e.target.value)} />
            </Field>
          </section>
        )}

        {step === 2 && (
          <section className="mt-8 space-y-4">
            <h1 className="font-display text-2xl font-extrabold tracking-tight">Tudo pronto</h1>
            <p className="text-sm text-muted-foreground">
              Próximo passo: cadastrar suas rendas, contas e despesas no menu Financeiro e Família. Seu painel mostra o
              mês atual assim que houver lançamentos.
            </p>
          </section>
        )}

        <div className="mt-8 flex justify-between">
          <Button variant="outline" disabled={step === 0 || busy} onClick={() => setStep((s) => s - 1)}>
            Voltar
          </Button>
          <Button variant="kinetic" disabled={busy || !userId} onClick={next}>
            {step === 2 ? "Ir para o painel" : "Continuar"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
