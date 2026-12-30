import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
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
  const [logged, setLogged] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setLogged(!!data.session));
  }, []);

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
        {token && logged === false && (
          <div className="space-y-3">
            <p className="text-sm">Entre com o e-mail que recebeu o convite (ou cadastre-se com ele) e abra este link de novo.</p>
            <Button asChild><Link to="/auth">Entrar ou cadastrar</Link></Button>
          </div>
        )}
        {token && logged === true && (
          <div className="space-y-3">
            <p className="text-sm">Ao aceitar, você passa a ver e cadastrar os dados desta família. Só funciona com o e-mail convidado.</p>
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
