import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Panel, Empty } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/gamificacao")({
  head: () => ({ meta: [{ title: "Gamificação — Discovery" }, { name: "description", content: "Gamificação do planejamento financeiro familiar." }, { property: "og:title", content: "Gamificação — Discovery" }, { property: "og:description", content: "Gamificação do planejamento financeiro familiar." }] }),
  component: Page,
});

function Page() {
  return (
    <>
      <PageHeader title="Gamificação" />
      <Panel><Empty>Esta tela ainda será construída. Nada do que você cadastra depende dela.</Empty></Panel>
    </>
  );
}
