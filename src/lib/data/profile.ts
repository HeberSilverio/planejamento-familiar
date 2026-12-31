import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

export interface Profile {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  cpf: string | null;
  cnpj: string | null;
  empresa_name: string | null;
  razao_social: string | null;
  avatar_url: string | null;
  custom_fields: Json;
  onboarding_step: number;
  onboarding_completed_at: string | null;
}

/** Perfil do usuário logado (tabela profiles, id = auth.users.id). */
export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (error) throw error;
  return (data as Profile | null) ?? null;
}

/** Cria ou atualiza o perfil do usuário logado. */
export async function saveProfile(userId: string, values: Partial<Omit<Profile, "id">>) {
  const { error } = await supabase.from("profiles").upsert({ id: userId, ...values }, { onConflict: "id" });
  if (error) throw error;
}

/** Perfil de quem está usando o app agora. */
export function useMyProfile() {
  return useQuery({
    queryKey: ["profile", "me"],
    queryFn: async () => {
      const { data } = await supabase.auth.getUser();
      return data.user ? fetchProfile(data.user.id) : null;
    },
  });
}
