-- Migração 14: empréstimo entre envelopes.
-- O envelope é mensal (renda do mês × %). Quando falta saldo em um, o usuário escolhe de qual pegar;
-- cada empréstimo fica registrado no mês, para o alerta de planejamento não respeitado.

CREATE TABLE IF NOT EXISTS public.envelope_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_tenant() REFERENCES public.profiles(id) ON DELETE CASCADE,
  month_key text NOT NULL CHECK (month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  from_category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  to_category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT emprestimo_entre_envelopes_diferentes CHECK (from_category_id <> to_category_id)
);
CREATE INDEX IF NOT EXISTS envelope_loans_user_idx ON public.envelope_loans (user_id, month_key);

ALTER TABLE public.envelope_loans ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.envelope_loans TO authenticated;
GRANT ALL ON public.envelope_loans TO service_role;

DROP POLICY IF EXISTS "own_select" ON public.envelope_loans;
DROP POLICY IF EXISTS "own_insert" ON public.envelope_loans;
DROP POLICY IF EXISTS "own_update" ON public.envelope_loans;
DROP POLICY IF EXISTS "own_delete" ON public.envelope_loans;
CREATE POLICY "own_select" ON public.envelope_loans FOR SELECT TO authenticated USING (user_id = public.current_tenant());
CREATE POLICY "own_insert" ON public.envelope_loans FOR INSERT TO authenticated WITH CHECK (user_id = public.current_tenant());
CREATE POLICY "own_update" ON public.envelope_loans FOR UPDATE TO authenticated
  USING (user_id = public.current_tenant()) WITH CHECK (user_id = public.current_tenant());
CREATE POLICY "own_delete" ON public.envelope_loans FOR DELETE TO authenticated USING (user_id = public.current_tenant());

DROP TRIGGER IF EXISTS set_updated_at ON public.envelope_loans;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.envelope_loans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS el_from_owner ON public.envelope_loans;
CREATE TRIGGER el_from_owner BEFORE INSERT OR UPDATE OF from_category_id ON public.envelope_loans
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('categories', 'from_category_id');
DROP TRIGGER IF EXISTS el_to_owner ON public.envelope_loans;
CREATE TRIGGER el_to_owner BEFORE INSERT OR UPDATE OF to_category_id ON public.envelope_loans
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('categories', 'to_category_id');
