import { createFileRoute } from "@tanstack/react-router";
import { MissionDashboard } from "@/components/app/MissionDashboard";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Missão — Discovery" },
      { name: "description", content: "O mês da família em um painel: gastos, envelopes, saldos, faturas e pendências." },
    ],
  }),
  component: MissionDashboard,
});
