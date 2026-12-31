-- Migração 18: desfazer a importação de uma fatura também remove o pagamento com valor informado.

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
  -- O pagamento criado por ela sai mesmo com valor ou conta corrigidos, a não ser que um extrato o tenha confirmado.
  DELETE FROM card_invoices c WHERE c.id = i.created_payment_id
    AND NOT EXISTS (SELECT 1 FROM statement_lines x WHERE x.card_invoice_id = c.id);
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

REVOKE ALL ON FUNCTION public.undo_statement_import(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.undo_statement_import(uuid) TO authenticated;
