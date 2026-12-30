import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/app/ui";

export const Route = createFileRoute("/convite")({
  head: () => ({
    meta: [{ title: "Convite — Discovery" }, { name: "robots", content: "noindex" }],
  }),
  component: ConvitePage,
});

function ConvitePage() {
  const navigate = useNavigate();
  const [token] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("token") ?? ""));
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ email: string; family_name: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const authUrl = `/auth?convite=${encodeURIComponent(token)}`;

  useEffect(() => {
    if (!token) return;
    supabase.auth.getSession().then(async ({ data }) => {
      // Sem sessão: vai direto ao cadastro (ou ao login, se o e-mail já tiver conta).
      if (!data.session) {
        window.location.replace(authUrl);
        return;
      }
      setSessionEmail(data.session.user.email ?? "");
      const { data: rows } = await supabase.rpc("get_invitation_info", { p_token: token });
      setInvite(rows?.[0] ?? null);
    });
  }, [token, authUrl]);

  async function trocarDeConta() {
    await supabase.auth.signOut();
    window.location.assign(authUrl);
  }

  const outroEmail = !!invite && sessionEmail?.toLowerCase() !== invite.email.toLowerCase();

  async function aceitar() {
    if (!token) return;
    const ok = window.confirm(
      "Ao entrar na família, tudo o que você cadastrou na sua própria conta (contas, cartões, lançamentos, metas) será apagado e não poderá ser recuperado. Continuar?",
    );
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc("accept_invitation", { p_token: token });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Você entrou na família");
    navigate({ to: "/dashboard" });
  }

  return (
    <main className="min-h-screen grid place-items-center p-4">
      <Panel title="Convite para a família" className="max-w-md w-full">
        {!token && <p className="text-sm">Link de convite incompleto. Peça um novo link a quem te convidou.</p>}
        {token && invite === undefined && <p className="text-sm">Carregando convite...</p>}
        {token && invite === null && (
          <p className="text-sm">Este convite é inválido, já foi usado ou expirou. Peça um novo link a quem te convidou.</p>
        )}
        {invite && outroEmail && (
          <div className="space-y-3">
            <p className="text-sm">
              O convite é para <strong>{invite.email}</strong>, mas você está conectado como <strong>{sessionEmail}</strong>.
            </p>
            <Button onClick={trocarDeConta}>Sair e continuar com o e-mail convidado</Button>
          </div>
        )}
        {invite && !outroEmail && (
          <div className="space-y-3">
            <p className="text-sm">
              Ao aceitar, você passa a ver e cadastrar os dados {invite.family_name ? <>da <strong>{invite.family_name}</strong></> : "desta família"}.
            </p>
            <p className="text-sm font-semibold text-destructive">
              Atenção: os dados que você já cadastrou na sua conta própria serão apagados. Depois de entrar, cadastre de novo a
              parte que cabe a você nesta família.
            </p>
            <Button onClick={aceitar} disabled={busy}>Aceitar convite</Button>
          </div>
        )}
      </Panel>
    </main>
  );
}
