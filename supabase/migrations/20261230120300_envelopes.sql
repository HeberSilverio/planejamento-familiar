-- Migração 4/4: orçamento por envelopes.
-- Origem: supabase/schema.sql (linhas 382-383).

-- Orçamento por envelopes: % da renda do mês destinado a cada categoria de despesa
alter table public.categories add column if not exists envelope_pct numeric not null default 0;
