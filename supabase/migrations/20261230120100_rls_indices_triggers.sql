-- Migração 2/4: índices, grants, RLS, políticas e triggers de todas as tabelas.
-- Origem: supabase/schema.sql (linhas 302-332).

-- ---------- Índices, grants, RLS, policies e triggers (todas as tabelas) ----------
do $$
declare t text;
begin
  foreach t in array array[
    'user_settings','family_members','income_sources','categories','accounts','credit_cards',
    'transactions','recurring_transactions','commitments','commitment_installments','debts',
    'debt_installments','planned_purchases','investments','investment_contributions',
    'financial_goals','simulations','simulation_items','gamification_profiles','missions',
    'member_missions','achievements'
  ] loop
    execute format('create index if not exists %I on public.%I (user_id)', t || '_user_idx', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own_select" on public.%I', t);
    execute format('drop policy if exists "own_insert" on public.%I', t);
    execute format('drop policy if exists "own_update" on public.%I', t);
    execute format('drop policy if exists "own_delete" on public.%I', t);
    execute format('create policy "own_select" on public.%I for select to authenticated using (auth.uid() = user_id)', t);
    execute format('create policy "own_insert" on public.%I for insert to authenticated with check (auth.uid() = user_id)', t);
    execute format('create policy "own_update" on public.%I for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)', t);
    execute format('create policy "own_delete" on public.%I for delete to authenticated using (auth.uid() = user_id)', t);
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

create index if not exists transactions_date_idx on public.transactions (user_id, date);
create index if not exists simulation_items_sim_idx on public.simulation_items (simulation_id);

