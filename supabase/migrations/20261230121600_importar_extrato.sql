-- Migração 16: importação de extrato bancário.
-- Cada linha importada fica registrada uma vez, com o que ela virou. Isso evita repetição e permite desfazer.

-- Valor real pago em um mês (a despesa fixa continua com o valor cadastrado nos outros meses).
ALTER TABLE public.obligation_payments ADD COLUMN IF NOT EXISTS amount numeric(12,2) CHECK (amount >= 0);
-- Valor que saiu da conta para pagar a fatura, que pode ser diferente das compras lançadas.
ALTER TABLE public.card_invoices ADD COLUMN IF NOT EXISTS paid_amount numeric(12,2) CHECK (paid_amount >= 0);

CREATE TABLE IF NOT EXISTS public.statement_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_tenant() REFERENCES public.profiles(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  lines_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_tenant() REFERENCES public.profiles(id) ON DELETE CASCADE,
  import_id uuid NOT NULL REFERENCES public.statement_imports(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  date date NOT NULL,
  description text NOT NULL,
  -- Com sinal: negativo saiu da conta, positivo entrou.
  amount numeric(12,2) NOT NULL CHECK (amount <> 0),
  -- Dois gastos iguais no mesmo dia são posições 1 e 2.
  position int NOT NULL DEFAULT 1 CHECK (position > 0),
  merchant_key text NOT NULL DEFAULT '',
  action text NOT NULL CHECK (action IN
    ('transaction', 'existing_transaction', 'transfer', 'existing_transfer', 'payment', 'invoice', 'linked')),
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  transfer_id uuid REFERENCES public.transfers(id) ON DELETE SET NULL,
  obligation_payment_id uuid REFERENCES public.obligation_payments(id) ON DELETE SET NULL,
  card_invoice_id uuid REFERENCES public.card_invoices(id) ON DELETE SET NULL,
  income_id uuid,
  -- Como o registro estava antes da importação; vazio quando ela o criou.
  previous jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, account_id, date, amount, position)
);
CREATE INDEX IF NOT EXISTS statement_imports_user_idx ON public.statement_imports (user_id, created_at);
CREATE INDEX IF NOT EXISTS statement_lines_import_idx ON public.statement_lines (import_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['statement_imports', 'statement_lines'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS own_select ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS own_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS own_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS own_delete ON public.%I', t);
    EXECUTE format('CREATE POLICY own_select ON public.%I FOR SELECT TO authenticated USING (user_id = public.current_tenant())', t);
    EXECUTE format('CREATE POLICY own_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = public.current_tenant())', t);
    EXECUTE format('CREATE POLICY own_update ON public.%I FOR UPDATE TO authenticated USING (user_id = public.current_tenant()) WITH CHECK (user_id = public.current_tenant())', t);
    EXECUTE format('CREATE POLICY own_delete ON public.%I FOR DELETE TO authenticated USING (user_id = public.current_tenant())', t);
    EXECUTE format('DROP TRIGGER IF EXISTS set_updated_at ON public.%I', t);
    EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS st_account_owner ON public.%I', t);
    EXECUTE format('CREATE TRIGGER st_account_owner BEFORE INSERT OR UPDATE OF account_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.check_same_owner(''accounts'', ''account_id'')', t);
  END LOOP;
END $$;

-- Grava a importação inteira ou nada. Roda com as permissões de quem chama: o RLS continua valendo.
CREATE OR REPLACE FUNCTION public.import_statement(p_account uuid, p_lines jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid := current_tenant();
  v_import uuid;
  l jsonb;
  v_date date;
  v_amount numeric(12,2);
  v_paid_at timestamptz;
  v_action text;
  v_prev jsonb;
  v_tx uuid;
  v_tr uuid;
  v_ob uuid;
  v_inv uuid;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Nenhum lançamento para importar';
  END IF;
  IF jsonb_array_length(p_lines) > 5000 THEN
    RAISE EXCEPTION 'Extrato grande demais. Importe um período menor.';
  END IF;

  INSERT INTO statement_imports (account_id, period_start, period_end, lines_count)
  SELECT p_account, min((x->>'date')::date), max((x->>'date')::date), count(*) FROM jsonb_array_elements(p_lines) x
  RETURNING id INTO v_import;

  FOR l IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_date := (l->>'date')::date;
    v_amount := (l->>'amount')::numeric;
    v_paid_at := (v_date + time '12:00') AT TIME ZONE 'America/Sao_Paulo';
    v_action := l->>'action';
    v_prev := NULL; v_tx := NULL; v_tr := NULL; v_ob := NULL; v_inv := NULL;

    IF v_action = 'transaction' THEN
      INSERT INTO transactions (date, description, amount, kind, category_id, account_id, paid, paid_at)
      VALUES (v_date, l->>'title', abs(v_amount), (CASE WHEN v_amount < 0 THEN 'expense' ELSE 'income' END)::tx_kind,
              (l->>'category_id')::uuid, p_account, true, v_paid_at)
      RETURNING id INTO v_tx;

    ELSIF v_action = 'existing_transaction' THEN
      SELECT id, jsonb_build_object('paid', paid, 'paid_at', paid_at, 'account_id', account_id) INTO v_tx, v_prev
      FROM transactions WHERE id = (l->>'ref')::uuid AND user_id = v_tenant;
      IF v_tx IS NULL THEN RAISE EXCEPTION 'Lançamento não encontrado. Atualize a página e tente de novo.'; END IF;
      UPDATE transactions SET paid = true, paid_at = v_paid_at, account_id = p_account WHERE id = v_tx;

    ELSIF v_action = 'transfer' THEN
      INSERT INTO transfers (from_account_id, to_account_id, amount, date, description)
      VALUES (CASE WHEN v_amount < 0 THEN p_account ELSE (l->>'ref')::uuid END,
              CASE WHEN v_amount < 0 THEN (l->>'ref')::uuid ELSE p_account END,
              abs(v_amount), v_date, l->>'title')
      RETURNING id INTO v_tr;

    ELSIF v_action = 'existing_transfer' THEN
      SELECT id, '{}'::jsonb INTO v_tr, v_prev FROM transfers WHERE id = (l->>'ref')::uuid AND user_id = v_tenant;
      IF v_tr IS NULL THEN RAISE EXCEPTION 'Transferência não encontrada. Atualize a página e tente de novo.'; END IF;

    ELSIF v_action = 'payment' THEN
      SELECT id, jsonb_build_object('paid_at', paid_at, 'amount', amount) INTO v_ob, v_prev FROM obligation_payments
      WHERE user_id = v_tenant AND source_type = l->>'source_type' AND source_id = (l->>'ref')::uuid AND month_key = l->>'month_key';
      IF v_ob IS NULL THEN
        INSERT INTO obligation_payments (source_type, source_id, month_key, paid_at, amount)
        VALUES (l->>'source_type', (l->>'ref')::uuid, l->>'month_key', v_paid_at, abs(v_amount)) RETURNING id INTO v_ob;
      ELSE
        UPDATE obligation_payments SET paid_at = v_paid_at, amount = abs(v_amount) WHERE id = v_ob;
      END IF;

    ELSIF v_action = 'invoice' THEN
      SELECT id, jsonb_build_object('paid_on', paid_on, 'account_id', account_id, 'paid_amount', paid_amount) INTO v_inv, v_prev
      FROM card_invoices WHERE credit_card_id = (l->>'ref')::uuid AND reference_month = l->>'month_key' AND user_id = v_tenant;
      IF v_inv IS NULL THEN
        INSERT INTO card_invoices (credit_card_id, reference_month, paid_on, account_id, paid_amount)
        VALUES ((l->>'ref')::uuid, l->>'month_key', v_date, p_account, abs(v_amount)) RETURNING id INTO v_inv;
      ELSE
        UPDATE card_invoices SET paid_on = v_date, account_id = p_account, paid_amount = abs(v_amount) WHERE id = v_inv;
      END IF;
    END IF;

    INSERT INTO statement_lines (import_id, account_id, date, description, amount, position, merchant_key, action,
                                 transaction_id, transfer_id, obligation_payment_id, card_invoice_id, income_id, previous)
    VALUES (v_import, p_account, v_date, l->>'description', v_amount, coalesce((l->>'position')::int, 1), coalesce(l->>'merchant_key', ''),
            v_action, v_tx, v_tr, v_ob, v_inv, CASE WHEN v_action = 'linked' THEN (l->>'ref')::uuid END, v_prev);
  END LOOP;
  RETURN v_import;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Parte deste extrato já foi importada. Atualize a página e envie o arquivo de novo.';
END;
$$;

-- Desfaz uma importação: apaga o que ela criou e devolve ao estado anterior o que ela só atualizou.
CREATE OR REPLACE FUNCTION public.undo_statement_import(p_import uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE s statement_lines;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM statement_imports WHERE id = p_import) THEN
    RAISE EXCEPTION 'Importação não encontrada';
  END IF;
  FOR s IN SELECT * FROM statement_lines WHERE import_id = p_import LOOP
    IF s.action = 'transaction' THEN
      DELETE FROM transactions WHERE id = s.transaction_id;
    ELSIF s.action = 'existing_transaction' THEN
      UPDATE transactions SET paid = (s.previous->>'paid')::boolean, paid_at = (s.previous->>'paid_at')::timestamptz,
        account_id = (SELECT a.id FROM accounts a WHERE a.id = (s.previous->>'account_id')::uuid) WHERE id = s.transaction_id;
    ELSIF s.action = 'transfer' THEN
      DELETE FROM transfers WHERE id = s.transfer_id;
    ELSIF s.action = 'payment' AND s.previous IS NULL THEN
      DELETE FROM obligation_payments WHERE id = s.obligation_payment_id;
    ELSIF s.action = 'payment' THEN
      UPDATE obligation_payments SET paid_at = (s.previous->>'paid_at')::timestamptz, amount = (s.previous->>'amount')::numeric
      WHERE id = s.obligation_payment_id;
    ELSIF s.action = 'invoice' AND s.previous IS NULL THEN
      DELETE FROM card_invoices WHERE id = s.card_invoice_id;
    ELSIF s.action = 'invoice' THEN
      UPDATE card_invoices SET paid_on = (s.previous->>'paid_on')::date, paid_amount = (s.previous->>'paid_amount')::numeric,
        account_id = (SELECT a.id FROM accounts a WHERE a.id = (s.previous->>'account_id')::uuid) WHERE id = s.card_invoice_id;
    END IF;
  END LOOP;
  DELETE FROM statement_imports WHERE id = p_import;
END;
$$;

REVOKE ALL ON FUNCTION public.import_statement(uuid, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.undo_statement_import(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.import_statement(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.undo_statement_import(uuid) TO authenticated;
