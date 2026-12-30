-- Migração 6: isolamento entre famílias nas referências entre tabelas.
-- O RLS já impede ler e gravar linhas de outra família, mas não impedia que um lançamento
-- apontasse para uma categoria, membro ou conta de outra família. Esta migração bloqueia
-- essas referências cruzadas. A checagem roda como o próprio usuário (SECURITY INVOKER):
-- se a linha referenciada não é visível para ele, a referência é recusada.

create or replace function public.check_same_owner()
returns trigger language plpgsql set search_path = public as $$
declare
  ref_table text := TG_ARGV[0];
  fk_column text := TG_ARGV[1];
  fk_value uuid;
  ref_owner uuid;
begin
  fk_value := nullif(to_jsonb(new) ->> fk_column, '')::uuid;
  if fk_value is null then
    return new;
  end if;
  execute format('select user_id from public.%I where id = $1', ref_table)
    into ref_owner using fk_value;
  if ref_owner is distinct from new.user_id then
    raise exception 'Referência inválida em %.% (registro não pertence a esta família)', TG_TABLE_NAME, fk_column
      using errcode = '23503';
  end if;
  return new;
end $$;

create trigger tx_category_owner before insert or update of category_id on public.transactions
  for each row execute function public.check_same_owner('categories', 'category_id');
create trigger tx_member_owner before insert or update of member_id on public.transactions
  for each row execute function public.check_same_owner('family_members', 'member_id');
create trigger tx_account_owner before insert or update of account_id on public.transactions
  for each row execute function public.check_same_owner('accounts', 'account_id');
create trigger tx_card_owner before insert or update of credit_card_id on public.transactions
  for each row execute function public.check_same_owner('credit_cards', 'credit_card_id');

create trigger rec_category_owner before insert or update of category_id on public.recurring_transactions
  for each row execute function public.check_same_owner('categories', 'category_id');

create trigger com_category_owner before insert or update of category_id on public.commitments
  for each row execute function public.check_same_owner('categories', 'category_id');
create trigger com_card_owner before insert or update of credit_card_id on public.commitments
  for each row execute function public.check_same_owner('credit_cards', 'credit_card_id');
create trigger com_member_owner before insert or update of member_id on public.commitments
  for each row execute function public.check_same_owner('family_members', 'member_id');

create trigger inc_member_owner before insert or update of member_id on public.income_sources
  for each row execute function public.check_same_owner('family_members', 'member_id');

create trigger comi_commitment_owner before insert or update of commitment_id on public.commitment_installments
  for each row execute function public.check_same_owner('commitments', 'commitment_id');
create trigger debi_debt_owner before insert or update of debt_id on public.debt_installments
  for each row execute function public.check_same_owner('debts', 'debt_id');
create trigger invc_investment_owner before insert or update of investment_id on public.investment_contributions
  for each row execute function public.check_same_owner('investments', 'investment_id');
create trigger simi_simulation_owner before insert or update of simulation_id on public.simulation_items
  for each row execute function public.check_same_owner('simulations', 'simulation_id');
create trigger gam_member_owner before insert or update of member_id on public.gamification_profiles
  for each row execute function public.check_same_owner('family_members', 'member_id');
create trigger mm_member_owner before insert or update of member_id on public.member_missions
  for each row execute function public.check_same_owner('family_members', 'member_id');
create trigger mm_mission_owner before insert or update of mission_id on public.member_missions
  for each row execute function public.check_same_owner('missions', 'mission_id');
create trigger ach_member_owner before insert or update of member_id on public.achievements
  for each row execute function public.check_same_owner('family_members', 'member_id');
