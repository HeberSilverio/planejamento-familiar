-- Migração 15: frente do gasto (pessoal, casa, PJ, reembolsável) e data do reembolso.
-- A frente é opcional: lançamento sem frente aparece na caixa-preta.

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS front text;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS reimbursed_on date;
ALTER TABLE public.commitments ADD COLUMN IF NOT EXISTS front text;
ALTER TABLE public.recurring_transactions ADD COLUMN IF NOT EXISTS front text;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['transactions', 'commitments', 'recurring_transactions'] LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_front_chk');
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (front IN (''pessoal'', ''casa'', ''pj'', ''reembolsavel''))',
      t, t || '_front_chk');
  END LOOP;
END $$;
