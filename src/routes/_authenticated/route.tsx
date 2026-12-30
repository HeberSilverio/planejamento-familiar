import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app/AppShell";
import { fetchProfile } from "@/lib/data/profile";
import { needsGuide } from "@/lib/data/setup";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    // Guia inicial obrigatório enquanto faltar membro, renda, conta ou despesa fixa.
    const profile = await fetchProfile(data.user.id);
    if (await needsGuide(data.user.id, profile)) throw redirect({ to: "/onboarding" });
    return { user: data.user, profile };
  },
  component: AppShell,
});
