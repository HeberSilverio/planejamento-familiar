-- Migração 13: transferências entre contas da família e pró-labore.
-- Só muda o saldo das contas. Não é receita nem despesa, para nada ser contado duas vezes.

CREATE TABLE IF NOT EXISTS public.transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_tenant() REFERENCES public.profiles(id) ON DELETE CASCADE,
  from_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  to_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  date date NOT NULL DEFAULT current_date,
  kind text NOT NULL DEFAULT 'transferencia' CHECK (kind IN ('transferencia', 'pro_labore')),
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT transferencia_entre_contas_diferentes CHECK (from_account_id <> to_account_id)
);
CREATE INDEX IF NOT EXISTS transfers_user_idx ON public.transfers (user_id, date);

ALTER TABLE public.transfers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.transfers TO authenticated;
GRANT ALL ON public.transfers TO service_role;

DROP POLICY IF EXISTS "own_select" ON public.transfers;
DROP POLICY IF EXISTS "own_insert" ON public.transfers;
DROP POLICY IF EXISTS "own_update" ON public.transfers;
DROP POLICY IF EXISTS "own_delete" ON public.transfers;
CREATE POLICY "own_select" ON public.transfers FOR SELECT TO authenticated USING (user_id = public.current_tenant());
CREATE POLICY "own_insert" ON public.transfers FOR INSERT TO authenticated WITH CHECK (user_id = public.current_tenant());
CREATE POLICY "own_update" ON public.transfers FOR UPDATE TO authenticated
  USING (user_id = public.current_tenant()) WITH CHECK (user_id = public.current_tenant());
CREATE POLICY "own_delete" ON public.transfers FOR DELETE TO authenticated USING (user_id = public.current_tenant());

DROP TRIGGER IF EXISTS set_updated_at ON public.transfers;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.transfers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS tr_from_owner ON public.transfers;
CREATE TRIGGER tr_from_owner BEFORE INSERT OR UPDATE OF from_account_id ON public.transfers
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('accounts', 'from_account_id');
DROP TRIGGER IF EXISTS tr_to_owner ON public.transfers;
CREATE TRIGGER tr_to_owner BEFORE INSERT OR UPDATE OF to_account_id ON public.transfers
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('accounts', 'to_account_id');
