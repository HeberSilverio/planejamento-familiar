import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/ui";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/mais")({
  head: () => ({ meta: [{ title: "Mais — Discovery" }] }),
  component: Page,
});

const GROUPS = [
  { title: "Futuro", items: [
    { to: "/objetivos", label: "Objetivos", text: "Reserva, viagem, casa: quanto falta e quando chega" },
    { to: "/investimentos", label: "Investimentos", text: "Os aportes que levam a nave até Marte" },
    { to: "/compras", label: "Compras planejadas", text: "O primeiro mês em que cada compra cabe" },
  ] },
  { title: "Tripulação", items: [
    { to: "/familia", label: "Família e rendas", text: "Quem participa, quanto entra e convites de acesso" },
    { to: "/gamificacao", label: "Gamificação", text: "Em construção" },
  ] },
  { title: "Sistema", items: [
    { to: "/relatorios", label: "Relatórios", text: "Gastos por categoria, por pessoa e por mês" },
    { to: "/configuracoes", hash: "categorias", label: "Categorias", text: "Criar, renomear e excluir" },
    { to: "/configuracoes", hash: "", label: "Configurações", text: "Meta de guardar, nome da família e aparência" },
  ] },
] as const;

function Page() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const logout = async () => {
    await supabase.auth.signOut();
    qc.clear();
    navigate({ to: "/auth" });
  };
  return (
    <>
      <PageHeader title="Mais" />
      <div className="max-w-2xl space-y-10">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h2 className="mb-1 text-sm text-muted-foreground">{g.title}</h2>
            {g.items.map((i) => (
              <Link key={i.label} to={i.to} {...("hash" in i && i.hash ? { hash: i.hash } : {})} className="line press"><span className="grow text-lg">{i.label}<small>{i.text}</small></span><ChevronRight className="size-4 text-muted-foreground" /></Link>
            ))}
          </section>
        ))}
        <Button variant="outline" onClick={logout}><LogOut /> Sair</Button>
      </div>
    </>
  );
}
