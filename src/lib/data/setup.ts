import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_CATEGORIES, limitToPct, setupReady, type SetupData } from "@/lib/setup";
import type { Category, TableName } from "@/lib/finance/types";
import { onlyDigits } from "@/lib/masks";
import { insertRows } from "./tables";
import type { Profile } from "./profile";

/** Quem já passou pela checagem nesta abertura do app: evita consultar de novo a cada tela. */
let checked: string | null = null;

async function count(table: Extract<TableName, "family_members" | "income_sources" | "accounts" | "recurring_transactions" | "commitments" | "debts">) {
  const { data, error } = await supabase.from(table).select("id");
  if (error) throw error;
  return data.length;
}

export const customFields = (profile: Profile | null) =>
  profile?.custom_fields && typeof profile.custom_fields === "object" && !Array.isArray(profile.custom_fields) ? profile.custom_fields : {};

export async function fetchSetup(profile: Profile | null): Promise<SetupData> {
  const [members, incomes, accounts, recurring, commitments, debts, categories] = await Promise.all([
   
    count("family_members"), count("income_sources"), count("accounts"), count("recurring_transactions"), count("commitments"), count("debts"),
    supabase.from("categories").select("kind, envelope_pct"),
  ]);
  if (categories.error) throw categories.error;
  return {
    profile: !!profile?.name?.trim() && onlyDigits(profile.whatsapp ?? profile.phone ?? "").length >= 10,
    members, incomes, accounts,
    expenses: recurring + commitments + debts,
    noFixedExpenses: customFields(profile)["sem_despesa_fixa"] === true,
    envelopes: customFields(profile)["envelopes_definidos"] === true || categories.data.some((c) => c.kind === "expense" && Number(c.envelope_pct) > 0),
  };
}

/**
 * O guia inicial é obrigatório enquanto faltar dado fundamental, mesmo para quem concluiu o cadastro antigo.
 * Quem entrou na família por convite não passa por ele: os dados são do titular.
 */
export async function needsGuide(userId: string, profile: Profile | null): Promise<boolean> {
  if (checked === userId) return false;
  const membership = await supabase.from("family_memberships").select("member_id").eq("member_id", userId).limit(1);
  if (membership.error) throw membership.error;
  const invited = membership.data.length > 0;
  if (!invited && (!profile?.onboarding_completed_at || !setupReady(await fetchSetup(profile)))) return true;
  checked = userId;
  return false;
}

/** Grava os envelopes da família: cria as categorias que faltam e zera as que ficaram de fora. */
export async function saveEnvelopes(income: number, rows: { id?: string | undefined; name: string; limit: number }[], current: Category[]) {
  const fresh = rows.filter((r) => !r.id);
  if (fresh.length) await insertRows("categories", fresh.map((r) => ({ name: r.name, kind: "expense", envelope_pct: limitToPct(r.limit, income) })));
  const changes = current.filter((c) => c.kind === "expense")
    .map((c) => ({ id: c.id, was: Number(c.envelope_pct), pct: limitToPct(rows.find((r) => r.id === c.id)?.limit ?? 0, income) })).filter((c) => c.was !== c.pct);
  const done = await Promise.all(changes.map((c) => supabase.from("categories").update({ envelope_pct: c.pct }).eq("id", c.id)));
  const failed = done.find((r) => r.error);
  if (failed?.error) throw failed.error;
}

let ensuring: Promise<Category[]> | null = null;

/** Garante as categorias iniciais e devolve todas. Chamadas ao mesmo tempo dividem a mesma execução, para não criar em dobro. */
export function ensureCategories(): Promise<Category[]> {
  ensuring ??= createCategories().finally(() => { ensuring = null; });
  return ensuring;
}

async function createCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from("categories").select("*").order("created_at");
  if (error) throw error;
  if (data.some((c) => c.kind === "expense")) return data;
  await insertRows("categories", DEFAULT_CATEGORIES.map((name) => ({ name, kind: "expense" })));
  const again = await supabase.from("categories").select("*").order("created_at");
  if (again.error) throw again.error;
  return again.data;
}
