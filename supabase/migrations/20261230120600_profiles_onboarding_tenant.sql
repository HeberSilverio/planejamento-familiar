-- Migração 7: perfil do usuário (tabela profiles), onboarding e vínculo user_id -> profiles.
--
-- 1. profiles passa a ter o mesmo padrão do client-hub (id = auth.users.id, name, email, phone,
--    whatsapp, cpf, cnpj, empresa_name, razao_social, avatar_url, custom_fields) e os campos de
--    onboarding (onboarding_step, onboarding_completed_at) e de aceite de termos.
-- 2. O trigger de cadastro preenche profiles e user_settings a partir do metadata do signup.
-- 3. Quem já se cadastrou antes desta migração (trigger não existia) recebe perfil e família.
-- 4. Todas as tabelas com user_id passam a referenciar profiles(id) com ON DELETE CASCADE:
--    o user_id é o UID do Supabase e cada linha pertence a exatamente um perfil (família).

-- ---------- 1. Colunas ----------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'full_name')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'name') THEN
    ALTER TABLE public.profiles RENAME COLUMN full_name TO name;
  END IF;
END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS whatsapp text,
  ADD COLUMN IF NOT EXISTS cpf text,
  ADD COLUMN IF NOT EXISTS cnpj text,
  ADD COLUMN IF NOT EXISTS empresa_name text,
  ADD COLUMN IF NOT EXISTS razao_social text,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS onboarding_step integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS privacy_version text,
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;

-- Os campos de aceite passam a ser preenchidos pelo cadastro; linhas antigas podem não ter.
ALTER TABLE public.profiles ALTER COLUMN terms_version DROP NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN privacy_version DROP NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN terms_accepted_at DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_cpf_format') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_cpf_format CHECK (cpf IS NULL OR cpf ~ '^[0-9]{11}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_cnpj_format') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_cnpj_format CHECK (cnpj IS NULL OR cnpj ~ '^[0-9]{14}$');
  END IF;
END $$;

-- ---------- 2. Trigger de cadastro ----------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
BEGIN
  INSERT INTO public.profiles (
    id, name, email, phone, whatsapp, terms_version, privacy_version, terms_accepted_at
  ) VALUES (
    NEW.id,
    COALESCE(meta ->> 'full_name', ''),
    COALESCE(NULLIF(meta ->> 'email', ''), NEW.email),
    NULLIF(meta ->> 'phone', ''),
    NULLIF(meta ->> 'phone', ''),
    COALESCE(meta ->> 'terms_version', 'nao_informado'),
    COALESCE(meta ->> 'privacy_version', 'nao_informado'),
    COALESCE((meta ->> 'terms_accepted_at')::timestamptz, now())
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_settings (user_id, family_name)
  VALUES (NEW.id, COALESCE(NULLIF(meta ->> 'family_name', ''), 'Minha família'))
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------- 3. Backfill de usuários já cadastrados ----------
INSERT INTO public.profiles (id, name, email, terms_version, privacy_version, terms_accepted_at)
SELECT u.id,
       COALESCE(u.raw_user_meta_data ->> 'full_name', ''),
       u.email,
       NULL, NULL, NULL
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_settings (user_id, family_name)
SELECT u.id, COALESCE(NULLIF(u.raw_user_meta_data ->> 'family_name', ''), 'Minha família')
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.user_settings s WHERE s.user_id = u.id)
ON CONFLICT (user_id) DO NOTHING;

-- ---------- 4. user_id -> profiles(id) em todas as tabelas de dados ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'user_settings','family_members','income_sources','categories','accounts','credit_cards',
    'transactions','recurring_transactions','commitments','commitment_installments','debts',
    'debt_installments','planned_purchases','investments','investment_contributions',
    'financial_goals','simulations','simulation_items','gamification_profiles','missions',
    'member_missions','achievements','obligation_payments'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_user_profile_fk') THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE',
        t, t || '_user_profile_fk');
    END IF;
  END LOOP;
END $$;
