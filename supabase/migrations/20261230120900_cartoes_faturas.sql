-- Migração 9: faturas de cartão.
-- A compra no cartão não sai da conta: entra na fatura do ciclo. A fatura só registra o
-- pagamento (data e conta de origem). Total e vencimento são calculados no motor, a partir
-- do fechamento e do vencimento do cartão; aqui fica apenas o que foi pago.

CREATE TABLE IF NOT EXISTS public.card_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  credit_card_id uuid NOT NULL REFERENCES public.credit_cards(id) ON DELETE CASCADE,
  reference_month text NOT NULL CHECK (reference_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  paid_on date,
  account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (credit_card_id, reference_month)
);

CREATE INDEX IF NOT EXISTS card_invoices_user_idx ON public.card_invoices (user_id);

ALTER TABLE public.card_invoices ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.card_invoices TO authenticated;
GRANT ALL ON public.card_invoices TO service_role;

DROP POLICY IF EXISTS "own_select" ON public.card_invoices;
DROP POLICY IF EXISTS "own_insert" ON public.card_invoices;
DROP POLICY IF EXISTS "own_update" ON public.card_invoices;
DROP POLICY IF EXISTS "own_delete" ON public.card_invoices;
CREATE POLICY "own_select" ON public.card_invoices FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own_insert" ON public.card_invoices FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own_update" ON public.card_invoices FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own_delete" ON public.card_invoices FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS set_updated_at ON public.card_invoices;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.card_invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- A conta de origem e o cartão precisam ser da mesma família (mesma checagem das outras tabelas).
DROP TRIGGER IF EXISTS ci_card_owner ON public.card_invoices;
CREATE TRIGGER ci_card_owner BEFORE INSERT OR UPDATE OF credit_card_id ON public.card_invoices
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('credit_cards', 'credit_card_id');
DROP TRIGGER IF EXISTS ci_account_owner ON public.card_invoices;
CREATE TRIGGER ci_account_owner BEFORE INSERT OR UPDATE OF account_id ON public.card_invoices
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('accounts', 'account_id');
