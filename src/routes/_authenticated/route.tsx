import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app/AppShell";
import { fetchProfile } from "@/lib/data/profile";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    // Onboarding obrigatório: quem ainda não concluiu é levado ao passo a passo inicial.
    const profile = await fetchProfile(data.user.id);
    if (!profile?.onboarding_completed_at && location.pathname !== "/onboarding") {
      throw redirect({ to: "/onboarding" });
    }
    return { user: data.user, profile };
  },
  component: AppShell,
});
