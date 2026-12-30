import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { MailCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { PasswordInput } from "@/components/app/PasswordInput";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/legal";
import { formatPhone, onlyDigits } from "@/lib/masks";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Entrar — Discovery" },
      { name: "description", content: "Acesse o planejamento financeiro da sua família." },
      { property: "og:title", content: "Entrar — Discovery" },
      { property: "og:description", content: "Acesse o planejamento financeiro da sua família." },
    ],
  }),
  component: AuthPage,
});

const loginSchema = z.object({
  email: z.string().trim().email("E-mail inválido"),
  password: z.string().min(1, "Informe a senha"),
});

const signupSchema = z.object({
  fullName: z.string().trim().min(3, "Informe seu nome completo"),
  familyName: z.string().trim().min(2, "Dê um nome para a sua família").max(60),
  email: z.string().trim().email("E-mail inválido"),
  phone: z
    .string()
    .trim()
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Informe um telefone com DDD"),
  password: z.string().min(8, "A senha precisa ter no mínimo 8 caracteres"),
  confirmPassword: z.string(),
  acceptTerms: z.boolean(),
});

type SignupValues = z.infer<typeof signupSchema>;
type Errors = Partial<Record<keyof SignupValues | "email" | "password", string>>;

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [form, setForm] = useState({
    fullName: "",
    familyName: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
    acceptTerms: false,
  });

  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ family_name: string; inviter_name: string; has_account: boolean } | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("convite");
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        if (token) window.location.replace(`/convite?token=${encodeURIComponent(token)}`);
        else navigate({ to: "/dashboard" });
        return;
      }
      if (!token) return;
      const { data: rows } = await supabase.rpc("get_invitation_info", { p_token: token });
      const info = rows?.[0];
      if (!info) {
        toast.error("Convite inválido, já usado ou expirado", { description: "Peça um novo link a quem te convidou." });
        return;
      }
      setInviteToken(token);
      setInvite(info);
      setMode(info.has_account ? "in" : "up");
      setForm((f) => ({ ...f, email: info.email, familyName: info.family_name.trim() || "Minha família" }));
    });
  }, [navigate]);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function switchMode() {
    setErrors({});
    setPendingEmail(null);
    setMode(mode === "in" ? "up" : "in");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});

    if (mode === "in") {
      const parsed = loginSchema.safeParse({ email: form.email, password: form.password });
      if (!parsed.success) {
        setErrors(fieldErrors(parsed.error));
        return;
      }
      setBusy(true);
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      setBusy(false);
      if (error) {
        toast.error("Não foi possível entrar", { description: traduzirErro(error.message) });
        return;
      }
      if (inviteToken) window.location.assign(`/convite?token=${encodeURIComponent(inviteToken)}`);
      else navigate({ to: "/dashboard" });
      return;
    }

    // Todas as validações rodam juntas, para o usuário ver de uma vez tudo o que falta.
    const parsed = signupSchema.safeParse(form);
    const errs: Errors = parsed.success ? {} : fieldErrors(parsed.error);
    if (!errs.confirmPassword && form.password !== form.confirmPassword) {
      errs.confirmPassword = "As senhas não coincidem";
    }
    if (!form.acceptTerms) {
      errs.acceptTerms = "Você precisa aceitar os termos para continuar";
    }
    if (Object.keys(errs).length > 0 || !parsed.success) {
      setErrors(errs);
      toast.error("Revise os campos destacados");
      return;
    }
    const v = parsed.data;
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: v.email,
      password: v.password,
      options: {
        emailRedirectTo: `${window.location.origin}/dashboard`,
        data: {
          full_name: v.fullName,
          family_name: v.familyName,
          phone: onlyDigits(v.phone),
          terms_version: TERMS_VERSION,
          privacy_version: PRIVACY_VERSION,
          terms_accepted_at: new Date().toISOString(),
          ...(inviteToken ? { invite_token: inviteToken } : {}),
        },
      },
    });
    setBusy(false);

    if (error) {
      toast.error("Não foi possível criar a conta", { description: traduzirErro(error.message) });
      return;
    }
    // Com confirmação de e-mail ativa, não há sessão: pedimos para confirmar.
    if (!data.session) {
      setPendingEmail(v.email);
      return;
    }
    toast.success("Conta criada! Bem-vindo ao Discovery.");
    navigate({ to: "/dashboard" });
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="kinetic hidden lg:flex flex-col justify-between p-12">
        <div className="font-display text-2xl font-extrabold tracking-tight">Discovery</div>
        <div>
          <p className="eyebrow text-primary">Planejamento familiar</p>
          <h1 className="font-display text-5xl font-extrabold italic tracking-tight mt-3 max-w-md">
            Veja hoje as consequências de amanhã.
          </h1>
          <p className="mt-4 text-on-dark/60 max-w-sm">
            Balanço do mês, meta de investimento, faturas, envelopes e simulações de compra, num só lugar.
          </p>
        </div>
        <p className="eyebrow text-on-dark/40">6 meses · 1 ano · 2 anos · 5 anos</p>
      </div>

      <div className="flex items-center justify-center p-6">
        {pendingEmail ? (
          <div className="glass w-full max-w-sm p-8 rise text-center">
            <MailCheck className="mx-auto h-10 w-10 text-primary" />
            <h2 className="font-display text-2xl font-extrabold tracking-tight mt-4">Confirme seu e-mail</h2>
            <p className="mt-3 text-sm text-muted-foreground">
              Enviamos um link de confirmação para <strong>{pendingEmail}</strong>. Depois de confirmar, volte aqui
              para entrar.
            </p>
            <Button variant="kinetic" className="w-full h-11 mt-6" onClick={() => { setPendingEmail(null); setMode("in"); }}>
              Ir para o login
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="glass w-full max-w-sm p-8 rise">
            <h2 className="font-display text-2xl font-extrabold tracking-tight">
              {mode === "in" ? "Entrar" : "Criar conta"}
            </h2>
            {invite && (
              <p className="mt-3 rounded-md border p-3 text-sm">
                {invite.inviter_name || "Alguém"} convidou você para participar
                {invite.family_name ? <> da <strong>{invite.family_name}</strong></> : " da família"}.{" "}
                {mode === "in" ? "Entre para aceitar o convite." : "Crie sua conta para entrar."}
              </p>
            )}

            <div className="mt-6 space-y-4">
              {mode === "up" && (
                <>
                  <Field id="fullName" label="Seu nome completo" error={errors.fullName}>
                    <Input id="fullName" autoComplete="name" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} />
                  </Field>
                  {!invite && (
                    <Field id="familyName" label="Nome da família" hint="Ex.: Família Silva" error={errors.familyName}>
                      <Input id="familyName" value={form.familyName} onChange={(e) => set("familyName", e.target.value)} />
                    </Field>
                  )}
                  <Field id="phone" label="Celular (com DDD)" error={errors.phone}>
                    <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(11) 90000-0000" maxLength={15} value={form.phone} onChange={(e) => set("phone", formatPhone(e.target.value))} />
                  </Field>
                </>
              )}

              <Field id="email" label="E-mail" error={errors.email}>
                <Input id="email" type="email" autoComplete="email" readOnly={!!invite} value={form.email} onChange={(e) => set("email", e.target.value)} />
              </Field>

              <Field id="password" label="Senha" hint={mode === "up" ? "Mínimo de 8 caracteres" : undefined} error={errors.password}>
                <PasswordInput
                  id="password"
                  autoComplete={mode === "up" ? "new-password" : "current-password"}
                  value={form.password}
                  onChange={(e) => set("password", e.target.value)}
                />
              </Field>

              {mode === "up" && (
                <>
                  <Field id="confirmPassword" label="Confirme a senha" error={errors.confirmPassword}>
                    <PasswordInput
                      id="confirmPassword"
                      autoComplete="new-password"
                      value={form.confirmPassword}
                      onChange={(e) => set("confirmPassword", e.target.value)}
                    />
                  </Field>

                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="acceptTerms"
                      checked={form.acceptTerms}
                      onCheckedChange={(c) => set("acceptTerms", c === true)}
                      className="mt-0.5"
                    />
                    <Label htmlFor="acceptTerms" className="text-sm font-normal leading-snug">
                      Li e aceito os{" "}
                      <Link to="/termos" target="_blank" className="underline text-primary">Termos de Uso</Link> e a{" "}
                      <Link to="/privacidade" target="_blank" className="underline text-primary">Política de Privacidade</Link>,
                      incluindo o tratamento dos meus dados financeiros para o planejamento da minha família.
                    </Label>
                  </div>
                  {errors.acceptTerms && (
                    <p className="text-xs text-destructive -mt-2" role="alert">{errors.acceptTerms}</p>
                  )}
                </>
              )}

              <Button type="submit" variant="kinetic" className="w-full h-11" disabled={busy}>
                {busy ? "Aguarde..." : mode === "in" ? "Entrar" : "Cadastrar"}
              </Button>
            </div>

            {!invite && (
              <button type="button" className="mt-6 text-sm text-muted-foreground hover:text-foreground" onClick={switchMode}>
                {mode === "in" ? "Não tem conta? Cadastre-se" : "Já tem conta? Entrar"}
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}

function fieldErrors(err: z.ZodError): Errors {
  const out: Errors = {};
  for (const issue of err.issues) {
    const key = issue.path[0] as keyof Errors | undefined;
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

function traduzirErro(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login")) return "E-mail ou senha incorretos.";
  if (m.includes("already registered") || m.includes("already been registered")) return "Já existe uma conta com este e-mail.";
  if (m.includes("email not confirmed")) return "Confirme seu e-mail antes de entrar.";
  if (m.includes("password should be at least")) return "A senha é curta demais.";
  if (m.includes("rate limit") || m.includes("too many")) return "Muitas tentativas. Aguarde alguns minutos.";
  return message;
}
