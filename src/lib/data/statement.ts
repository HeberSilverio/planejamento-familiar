import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { StoredLine } from "@/lib/finance/types";

const TOUCHED = ["credit_cards", "commitments", "transactions", "transfers", "obligation_payments", "card_invoices", "statement_imports", "statement_lines"];

/** Importar e desfazer são operações únicas no banco: entram por inteiro ou não entram. */
export function useStatementImport() {
  const qc = useQueryClient();
  const refresh = () => Promise.all(TOUCHED.map((t) => qc.invalidateQueries({ queryKey: [t] })));
  const save = useMutation({
    mutationFn: async ({ account, lines }: { account: string; lines: Record<string, unknown>[] }) => {
      const { data, error } = await supabase.rpc("import_statement", { p_account: account, p_lines: lines as Json });
      if (error) throw error;
      return data;
    },
    onSuccess: refresh,
    onError: (e: Error & { code?: string }) => toast.error("Nada foi gravado", {
      description: e.code === "PGRST202" ? "Falta rodar a migração 16 (importar extrato) no Supabase." : e.message,
    }),
  });
  const saveInvoice = useMutation({
    mutationFn: async (v: { card: Record<string, unknown>; month: string; due: string; paidOn: string | null; paidAmount?: number | null; lines: Record<string, unknown>[] }) => {
      const { data, error } = await supabase.rpc("import_card_invoice", { p_card: v.card as Json, p_month: v.month, p_due: v.due, p_paid: !!v.paidOn, p_lines: v.lines as Json });
      if (error) throw error;
      // A importação grava o pagamento no vencimento. Aqui entram o dia e o valor informados.
      if (v.paidOn) {
        const made = await supabase.from("statement_imports").select("created_payment_id").eq("id", data).single();
        const id = made.data?.created_payment_id;
        const fixed = id ? await supabase.from("card_invoices").update({ paid_on: v.paidOn, paid_amount: v.paidAmount ?? null }).eq("id", id) : made;
        if (fixed.error) toast.warning("Fatura importada, mas o dia e o valor do pagamento não foram salvos", { description: "Corrija em Cartões e faturas, Pagamentos de fatura." });
      }
      return data;
    },
    onSuccess: refresh,
    onError: (e: Error & { code?: string }) => toast.error("Nada foi gravado", {
      description: e.code === "PGRST202" ? "Falta rodar a migração 17 (importar fatura) no Supabase." : e.message,
    }),
  });
  const undo = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("undo_statement_import", { p_import: id });
      if (error) throw error;
    },
    onSuccess: async () => { await refresh(); toast.success("Importação desfeita"); },
    onError: (e: Error) => toast.error("Não foi possível desfazer", { description: e.message }),
  });
  return { save, saveInvoice, undo };
}

/** Entrada do extrato que não é renda nova: sai da receita e continua no saldo da conta. */
export function useNotNewIncome() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ line, source }: { line: StoredLine; source: string | null }) => {
      const linked = await supabase.from("statement_lines").update({ action: "linked", income_id: source, transaction_id: null }).eq("id", line.id);
      if (linked.error) throw linked.error;
      const gone = await supabase.from("transactions").delete().eq("id", line.transaction_id!);
      if (gone.error) {
        // Sem isto o valor contaria duas vezes no saldo.
        await supabase.from("statement_lines").update({ action: line.action, income_id: line.income_id, transaction_id: line.transaction_id }).eq("id", line.id);
        throw gone.error;
      }
    },
    onSettled: () => Promise.all(["transactions", "statement_lines"].map((t) => qc.invalidateQueries({ queryKey: [t] }))),
    onError: (e: Error) => toast.error("Não foi possível salvar", { description: e.message }),
  });
}
