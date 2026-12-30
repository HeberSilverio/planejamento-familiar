import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/app/ui";
import { useTable } from "@/lib/data/tables";
import { dateBR } from "@/lib/format";

type Membership = { member_id: string; family_id: string; member_name: string; member_email: string; created_at: string };
type Invitation = { id: string; email: string; token: string; expires_at: string; accepted_at: string | null };

const inviteLink = (token: string) => `${window.location.origin}/convite?token=${token}`;

/** Titular convida pessoas por e-mail; membros aceitos aparecem na lista e podem ser removidos. */
export function FamilyAccess() {
  const qc = useQueryClient();
  const memberships = useTable<Membership>("family_memberships", "created_at").data ?? [];
  const invitations = useTable<Invitation>("family_invitations", "created_at").data ?? [];
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  const pending = invitations.filter((i) => !i.accepted_at && new Date(i.expires_at) > new Date());

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const mail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      toast.error("Informe um e-mail válido");
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("family_invitations").insert({ email: mail });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setEmail("");
    toast.success("Convite criado. Copie o link e envie para a pessoa.");
    qc.invalidateQueries();
  }

  async function copy(token: string) {
    await navigator.clipboard.writeText(inviteLink(token));
    toast.success("Link copiado");
  }

  async function cancelInvite(id: string) {
    const { error } = await supabase.from("family_invitations").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    qc.invalidateQueries();
  }

  async function removeMember(memberId: string, label: string) {
    if (!window.confirm(`Remover ${label} da família? Essa pessoa perde o acesso aos dados imediatamente.`)) return;
    const { error } = await supabase.from("family_memberships").delete().eq("member_id", memberId);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Membro removido");
    qc.invalidateQueries();
  }

  return (
    <Panel title="Membros com acesso" className="lg:col-span-2">
      <form onSubmit={invite} className="flex flex-col sm:flex-row gap-2 mb-4">
        <Input
          type="email"
          placeholder="e-mail da pessoa (ex.: esposa@email.com)"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="E-mail do membro"
        />
        <Button type="submit" disabled={busy}>Gerar convite</Button>
      </form>
      <p className="text-xs text-muted-foreground mb-4">
        A pessoa entra com o e-mail convidado, cria a conta se precisar e abre o link. Ela passa a ver e cadastrar
        contas, lançamentos e cartões desta família. O convite vale por 7 dias.
      </p>

      {pending.map((i) => (
        <div key={i.id} className="flex items-center justify-between gap-3 py-2 border-t">
          <div className="min-w-0">
            <p className="font-semibold truncate">{i.email}</p>
            <p className="text-xs text-muted-foreground">Convite pendente · expira em {dateBR(i.expires_at.slice(0, 10))}</p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => copy(i.token)}>Copiar link</Button>
            <Button variant="ghost" size="sm" onClick={() => cancelInvite(i.id)}>Cancelar</Button>
          </div>
        </div>
      ))}

      {memberships.map((m) => (
        <div key={m.member_id} className="flex items-center justify-between gap-3 py-2 border-t">
          <div className="min-w-0">
            <p className="font-semibold truncate">{m.member_name || m.member_email}</p>
            <p className="text-xs text-muted-foreground truncate">{m.member_email} · membro desde {dateBR(m.created_at.slice(0, 10))}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => removeMember(m.member_id, m.member_name || m.member_email)}>
            Remover
          </Button>
        </div>
      ))}

      {pending.length === 0 && memberships.length === 0 && (
        <p className="text-sm text-muted-foreground">Ninguém convidado ainda.</p>
      )}
    </Panel>
  );
}
