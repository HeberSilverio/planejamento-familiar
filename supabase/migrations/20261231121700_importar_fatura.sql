-- Migração 17: importação da fatura do cartão.
-- A fatura usa as mesmas tabelas do extrato: cada importação é de uma conta ou de um cartão.

-- Fatura em que o banco colocou a compra. Vazio: o app calcula pelo dia do fechamento.
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS invoice_month text CHECK (invoice_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
-- Número da primeira parcela que o app acompanha. Em "03/10" é 3: as anteriores já foram pagas.
ALTER TABLE public.commitments ADD COLUMN IF NOT EXISTS first_installment int NOT NULL DEFAULT 1 CHECK (first_installment > 0);

ALTER TABLE public.statement_imports ALTER COLUMN account_id DROP NOT NULL;
ALTER TABLE public.statement_imports ADD COLUMN IF NOT EXISTS credit_card_id uuid REFERENCES public.credit_cards(id) ON DELETE CASCADE;
ALTER TABLE public.statement_imports ADD COLUMN IF NOT EXISTS invoice_month text;
-- Para desfazer: o cartão e o pagamento que esta importação criou.
ALTER TABLE public.statement_imports ADD COLUMN IF NOT EXISTS created_card boolean NOT NULL DEFAULT false;
ALTER TABLE public.statement_imports ADD COLUMN IF NOT EXISTS created_payment_id uuid;

ALTER TABLE public.statement_lines ALTER COLUMN account_id DROP NOT NULL;
ALTER TABLE public.statement_lines ADD COLUMN IF NOT EXISTS credit_card_id uuid REFERENCES public.credit_cards(id) ON DELETE CASCADE;
ALTER TABLE public.statement_lines ADD COLUMN IF NOT EXISTS invoice_month text;
ALTER TABLE public.statement_lines ADD COLUMN IF NOT EXISTS commitment_id uuid REFERENCES public.commitments(id) ON DELETE SET NULL;

ALTER TABLE public.statement_imports DROP CONSTRAINT IF EXISTS statement_imports_origem;
ALTER TABLE public.statement_imports ADD CONSTRAINT statement_imports_origem CHECK (num_nonnulls(account_id, credit_card_id) = 1);
ALTER TABLE public.statement_lines DROP CONSTRAINT IF EXISTS statement_lines_origem;
ALTER TABLE public.statement_lines ADD CONSTRAINT statement_lines_origem CHECK (num_nonnulls(account_id, credit_card_id) = 1);
ALTER TABLE public.statement_lines DROP CONSTRAINT IF EXISTS statement_lines_action_check;
ALTER TABLE public.statement_lines ADD CONSTRAINT statement_lines_action_check CHECK (action IN
  ('transaction', 'existing_transaction', 'transfer', 'existing_transfer', 'payment', 'invoice', 'linked', 'installment', 'existing_installment', 'move_bill'));

-- A mesma parcela aparece todo mês com a mesma data e o mesmo valor: por isso a fatura entra na chave.
CREATE UNIQUE INDEX IF NOT EXISTS statement_lines_card_key ON public.statement_lines
  (user_id, credit_card_id, invoice_month, date, amount, position) WHERE credit_card_id IS NOT NULL;

DROP TRIGGER IF EXISTS st_card_owner ON public.statement_imports;
CREATE TRIGGER st_card_owner BEFORE INSERT OR UPDATE OF credit_card_id ON public.statement_imports
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('credit_cards', 'credit_card_id');
DROP TRIGGER IF EXISTS st_card_owner ON public.statement_lines;
CREATE TRIGGER st_card_owner BEFORE INSERT OR UPDATE OF credit_card_id ON public.statement_lines
  FOR EACH ROW EXECUTE FUNCTION public.check_same_owner('credit_cards', 'credit_card_id');

-- Ao mudar a data ou o cartão de uma compra, a fatura volta a ser calculada.
CREATE OR REPLACE FUNCTION public.clear_invoice_month() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.date, NEW.credit_card_id) IS DISTINCT FROM (OLD.date, OLD.credit_card_id) AND NEW.invoice_month IS NOT DISTINCT FROM OLD.invoice_month THEN
    NEW.invoice_month := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tx_clear_invoice_month ON public.transactions;
CREATE TRIGGER tx_clear_invoice_month BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.clear_invoice_month();

-- Grava a fatura inteira ou nada. Sem p_card->>'id', cria o cartão. Nas linhas, negativo é compra e positivo é crédito.
CREATE OR REPLACE FUNCTION public.import_card_invoice(p_card jsonb, p_month text, p_due date, p_paid boolean, p_lines jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid := current_tenant();
  v_card uuid := (p_card->>'id')::uuid;
  v_new boolean := (p_card->>'id') IS NULL;
  v_import uuid;
  v_payment uuid;
  l jsonb;
  v_amount numeric(12,2);
  v_number int;
  v_action text;
  v_prev jsonb;
  v_tx uuid;
  v_com uuid;
  v_bill uuid;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Nenhuma compra para importar';
  END IF;
  IF jsonb_array_length(p_lines) > 2000 THEN RAISE EXCEPTION 'Fatura grande demais'; END IF;
  IF p_month IS NULL OR p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR p_due IS NULL THEN RAISE EXCEPTION 'Informe o vencimento da fatura'; END IF;

  IF v_new THEN
    INSERT INTO credit_cards (name, credit_limit, closing_day, due_day)
    VALUES (p_card->>'name', coalesce((p_card->>'credit_limit')::numeric, 0), (p_card->>'closing_day')::int, (p_card->>'due_day')::int)
    RETURNING id INTO v_card;
  ELSE
    -- Cartão antigo sem os dias: completa com os da fatura.
    UPDATE credit_cards SET closing_day = coalesce(closing_day, (p_card->>'closing_day')::int), due_day = coalesce(due_day, (p_card->>'due_day')::int)
    WHERE id = v_card AND user_id = v_tenant;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cartão não encontrado. Atualize a página e tente de novo.'; END IF;
  END IF;

  IF p_paid AND NOT EXISTS (SELECT 1 FROM card_invoices WHERE credit_card_id = v_card AND reference_month = p_month) THEN
    INSERT INTO card_invoices (credit_card_id, reference_month, paid_on) VALUES (v_card, p_month, p_due) RETURNING id INTO v_payment;
  END IF;

  INSERT INTO statement_imports (credit_card_id, invoice_month, created_card, created_payment_id, period_start, period_end, lines_count)
  SELECT v_card, p_month, v_new, v_payment, min((x->>'date')::date), max((x->>'date')::date), count(*) FROM jsonb_array_elements(p_lines) x
  RETURNING id INTO v_import;

  FOR l IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_amount := (l->>'amount')::numeric;
    v_action := l->>'action';
    v_prev := NULL; v_tx := NULL; v_com := NULL; v_bill := NULL;

    IF v_action = 'transaction' THEN
      INSERT INTO transactions (date, description, amount, kind, category_id, credit_card_id, invoice_month)
      VALUES ((l->>'date')::date, l->>'title', abs(v_amount), (CASE WHEN v_amount < 0 THEN 'expense' ELSE 'income' END)::tx_kind,
              (l->>'category_id')::uuid, v_card, p_month)
      RETURNING id INTO v_tx;

    ELSIF v_action = 'existing_transaction' THEN
      SELECT id, jsonb_build_object('invoice_month', invoice_month) INTO v_tx, v_prev
      FROM transactions WHERE id = (l->>'ref')::uuid AND credit_card_id = v_card AND user_id = v_tenant;
      IF v_tx IS NULL THEN RAISE EXCEPTION 'Lançamento não encontrado. Atualize a página e tente de novo.'; END IF;
      UPDATE transactions SET invoice_month = p_month WHERE id = v_tx;

    ELSIF v_action = 'installment' THEN
      v_number := (l->>'number')::int;
      INSERT INTO commitments (name, kind, installment_amount, installments_total, first_installment, first_due_date, category_id, credit_card_id)
      VALUES (l->>'title', 'installment', abs(v_amount), (l->>'total')::int - v_number + 1, v_number, p_due, (l->>'category_id')::uuid, v_card)
      RETURNING id INTO v_com;

    ELSIF v_action = 'existing_installment' THEN
      SELECT id INTO v_com FROM commitments WHERE id = (l->>'ref')::uuid AND credit_card_id = v_card AND user_id = v_tenant;
      IF v_com IS NULL THEN RAISE EXCEPTION 'Parcelamento não encontrado. Atualize a página e tente de novo.'; END IF;

    ELSIF v_action = 'move_bill' THEN
      -- A despesa fixa termina no mês anterior e continua como assinatura do cartão.
      SELECT id, jsonb_build_object('recurring_id', id, 'end_date', end_date) INTO v_bill, v_prev
      FROM recurring_transactions WHERE id = (l->>'ref')::uuid AND kind = 'expense' AND user_id = v_tenant;
      IF v_bill IS NULL THEN RAISE EXCEPTION 'Despesa fixa não encontrada. Atualize a página e tente de novo.'; END IF;
      INSERT INTO commitments (name, kind, installment_amount, first_due_date, category_id, credit_card_id)
      SELECT name, 'recurring', abs(v_amount), p_due, category_id, v_card FROM recurring_transactions WHERE id = v_bill
      RETURNING id INTO v_com;
      UPDATE recurring_transactions SET end_date = date_trunc('month', p_due)::date - 1 WHERE id = v_bill;

    ELSE
      RAISE EXCEPTION 'Tipo de linha desconhecido na fatura';
    END IF;

    INSERT INTO statement_lines (import_id, credit_card_id, invoice_month, date, description, amount, position, merchant_key, action,
                                 transaction_id, commitment_id, previous)
    VALUES (v_import, v_card, p_month, (l->>'date')::date, l->>'description', v_amount, coalesce((l->>'position')::int, 1),
            coalesce(l->>'merchant_key', ''), v_action, v_tx, v_com, v_prev);
  END LOOP;
  RETURN v_import;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Parte desta fatura já foi importada. Atualize a página e envie o arquivo de novo.';
END;
$$;

-- Desfaz extrato ou fatura.
CREATE OR REPLACE FUNCTION public.undo_statement_import(p_import uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  s statement_lines;
  i statement_imports;
BEGIN
  SELECT * INTO i FROM statement_imports WHERE id = p_import;
  IF NOT FOUND THEN RAISE EXCEPTION 'Importação não encontrada'; END IF;
  FOR s IN SELECT * FROM statement_lines WHERE import_id = p_import LOOP
    IF s.action = 'transaction' THEN
      DELETE FROM transactions WHERE id = s.transaction_id;
    ELSIF s.action = 'existing_transaction' AND s.credit_card_id IS NOT NULL THEN
      UPDATE transactions SET invoice_month = s.previous->>'invoice_month' WHERE id = s.transaction_id;
    ELSIF s.action = 'existing_transaction' THEN
      UPDATE transactions SET paid = (s.previous->>'paid')::boolean, paid_at = (s.previous->>'paid_at')::timestamptz,
        account_id = (SELECT a.id FROM accounts a WHERE a.id = (s.previous->>'account_id')::uuid) WHERE id = s.transaction_id;
    ELSIF s.action = 'installment' THEN
      DELETE FROM commitments WHERE id = s.commitment_id;
    ELSIF s.action = 'move_bill' THEN
      DELETE FROM commitments WHERE id = s.commitment_id;
      UPDATE recurring_transactions SET end_date = (s.previous->>'end_date')::date WHERE id = (s.previous->>'recurring_id')::uuid;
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
  -- O pagamento só sai se continuar como a importação deixou.
  DELETE FROM card_invoices WHERE id = i.created_payment_id AND account_id IS NULL AND paid_amount IS NULL;
  DELETE FROM statement_imports WHERE id = p_import;
  -- O cartão só sai se nada mais o usa.
  IF i.created_card THEN
    DELETE FROM credit_cards c WHERE c.id = i.credit_card_id
      AND NOT EXISTS (SELECT 1 FROM transactions x WHERE x.credit_card_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM commitments x WHERE x.credit_card_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM card_invoices x WHERE x.credit_card_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM statement_imports x WHERE x.credit_card_id = c.id);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.import_card_invoice(jsonb, text, date, boolean, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.undo_statement_import(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.import_card_invoice(jsonb, text, date, boolean, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.undo_statement_import(uuid) TO authenticated;
