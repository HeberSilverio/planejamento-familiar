import { createFileRoute } from "@tanstack/react-router";

// Healthcheck para o Docker Swarm e o Traefik: responde 200 sem depender do Supabase.
export const Route = createFileRoute("/health")({
  server: {
    handlers: {
      GET: () =>
        new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        }),
    },
  },
});
