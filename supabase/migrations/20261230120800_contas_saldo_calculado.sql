-- Migração 8: contas com saldo calculado.
-- O saldo deixa de ser digitado: ele é saldo inicial + movimentos dos lançamentos ligados à conta.
-- Cada família cadastra as próprias contas (nome, tipo, saldo inicial e data do saldo inicial).

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'corrente',
  ADD COLUMN IF NOT EXISTS opening_balance numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opening_date date NOT NULL DEFAULT current_date,
  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_kind_chk') THEN
    ALTER TABLE public.accounts ADD CONSTRAINT accounts_kind_chk
      CHECK (kind IN ('corrente', 'poupanca', 'carteira', 'investimento', 'outra'));
  END IF;
END $$;

-- Saldo guardado à mão deixa de existir: o saldo é calculado a partir dos lançamentos.
-- Se você já digitou saldos de teste, eles são descartados aqui.
ALTER TABLE public.accounts DROP COLUMN IF EXISTS balance;

-- Lançamentos que saem ou entram de uma conta são consultados por conta e data.
CREATE INDEX IF NOT EXISTS transactions_account_idx ON public.transactions (user_id, account_id, date);
