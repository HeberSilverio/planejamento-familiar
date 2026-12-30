-- Migração 5: perfil do usuário e criação automática da família ao cadastrar.
-- Ao criar uma conta em auth.users, cria o perfil (aceites de termos) e a linha de
-- user_settings (nome da família). Os dados vêm de raw_user_meta_data enviado no signup.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  terms_version text not null,
  privacy_version text not null,
  terms_accepted_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

drop policy if exists "own_select" on public.profiles;
drop policy if exists "own_update" on public.profiles;
create policy "own_select" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "own_update" on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

drop trigger if exists set_updated_at on public.profiles;
create trigger set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, full_name, phone, terms_version, privacy_version, terms_accepted_at)
  values (
    new.id,
    coalesce(meta ->> 'full_name', ''),
    nullif(meta ->> 'phone', ''),
    coalesce(meta ->> 'terms_version', 'nao_informado'),
    coalesce(meta ->> 'privacy_version', 'nao_informado'),
    coalesce((meta ->> 'terms_accepted_at')::timestamptz, now())
  )
  on conflict (id) do nothing;

  insert into public.user_settings (user_id, family_name)
  values (new.id, coalesce(nullif(meta ->> 'family_name', ''), 'Minha família'))
  on conflict (user_id) do nothing;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
