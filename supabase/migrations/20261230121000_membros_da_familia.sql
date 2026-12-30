-- Migração 10: membros da família com login próprio.
-- Conceito: user_id continua sendo o "tenant" da família (o UID do titular).
-- Um membro convidado pertence ao tenant do titular, então vê e cria dados nele.
-- Sem vínculo, o tenant é o próprio usuário, como antes.

-- 1) Tenant do usuário logado: o titular da família à qual pertence, ou ele mesmo.
CREATE OR REPLACE FUNCTION public.current_tenant()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN COALESCE(
    (SELECT fm.family_id FROM public.family_memberships fm WHERE fm.member_id = auth.uid()),
    auth.uid()
  );
END;
$$;
REVOKE ALL ON FUNCTION public.current_tenant() FROM public;
GRANT EXECUTE ON FUNCTION public.current_tenant() TO authenticated;

-- 2) Vínculo de membro com a família.
CREATE TABLE IF NOT EXISTS public.family_memberships (
  member_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  family_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_name text NOT NULL DEFAULT '',
  member_email text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'membro' CHECK (role IN ('membro')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (member_id <> family_id)
);
CREATE INDEX IF NOT EXISTS family_memberships_family_idx ON public.family_memberships (family_id);
ALTER TABLE public.family_memberships ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.family_memberships TO authenticated;
GRANT ALL ON public.family_memberships TO service_role;

DROP POLICY IF EXISTS "membros_select" ON public.family_memberships;
DROP POLICY IF EXISTS "titular_remove_membro" ON public.family_memberships;
-- Membro vê o próprio vínculo; titular vê os membros da sua família.
CREATE POLICY "membros_select" ON public.family_memberships FOR SELECT TO authenticated
  USING (member_id = auth.uid() OR family_id = auth.uid());
-- Só o titular remove membros. Criação só pelo convite (função abaixo).
CREATE POLICY "titular_remove_membro" ON public.family_memberships FOR DELETE TO authenticated
  USING (family_id = auth.uid());

-- 3) Convites enviados pelo titular.
CREATE TABLE IF NOT EXISTS public.family_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (position('@' in email) > 1),
  token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  role text NOT NULL DEFAULT 'membro' CHECK (role IN ('membro')),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_invitations_user_idx ON public.family_invitations (user_id);
ALTER TABLE public.family_invitations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.family_invitations TO authenticated;
GRANT ALL ON public.family_invitations TO service_role;

DROP POLICY IF EXISTS "own_select" ON public.family_invitations;
DROP POLICY IF EXISTS "own_insert" ON public.family_invitations;
DROP POLICY IF EXISTS "own_update" ON public.family_invitations;
DROP POLICY IF EXISTS "own_delete" ON public.family_invitations;
CREATE POLICY "own_select" ON public.family_invitations FOR SELECT TO authenticated USING (user_id = auth.uid());
-- Só o titular convida: quem já é membro não cria convite.
CREATE POLICY "own_insert" ON public.family_invitations FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND NOT EXISTS (SELECT 1 FROM public.family_memberships fm WHERE fm.member_id = auth.uid()));
CREATE POLICY "own_update" ON public.family_invitations FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "own_delete" ON public.family_invitations FOR DELETE TO authenticated USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS set_updated_at ON public.family_invitations;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.family_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4) Aceite do convite. Só o e-mail convidado consegue aceitar, uma vez e dentro do prazo.
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  me uuid := auth.uid();
  inv public.family_invitations;
  me_email text;
  me_name text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta antes de aceitar o convite' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO inv FROM public.family_invitations
    WHERE token = p_token AND accepted_at IS NULL AND expires_at > now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite inválido, já usado ou expirado';
  END IF;

  SELECT lower(u.email) INTO me_email FROM auth.users u WHERE u.id = me;
  IF me_email IS DISTINCT FROM lower(inv.email) THEN
    RAISE EXCEPTION 'Este convite foi enviado para outro e-mail' USING ERRCODE = '42501';
  END IF;

  IF inv.user_id = me THEN
    RAISE EXCEPTION 'Você já é o titular desta família';
  END IF;

  -- Quem já é titular de uma família com membros não pode ser absorvido por outra.
  IF EXISTS (SELECT 1 FROM public.family_memberships WHERE family_id = me) THEN
    RAISE EXCEPTION 'Esta conta já tem membros e não pode entrar em outra família';
  END IF;

  SELECT p.name INTO me_name FROM public.profiles p WHERE p.id = me;

  INSERT INTO public.family_memberships (member_id, family_id, member_name, member_email, role)
    VALUES (me, inv.user_id, COALESCE(me_name, ''), me_email, inv.role)
    ON CONFLICT (member_id) DO NOTHING;

  UPDATE public.family_invitations SET accepted_at = now() WHERE id = inv.id;

  -- Membro não passa pelo onboarding: a família já existe.
  UPDATE public.profiles SET onboarding_completed_at = COALESCE(onboarding_completed_at, now()) WHERE id = me;
END;
$$;
REVOKE ALL ON FUNCTION public.accept_invitation(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid) TO authenticated;

-- 5) Tabelas da família passam a usar o tenant (titular) no default e nas políticas.
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.column_name = 'user_id' AND c.table_name <> 'profiles'
      AND c.table_name NOT IN ('family_invitations')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN user_id SET DEFAULT public.current_tenant()', t);
    EXECUTE format('DROP POLICY IF EXISTS own_select ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS own_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS own_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS own_delete ON public.%I', t);
    EXECUTE format('CREATE POLICY own_select ON public.%I FOR SELECT TO authenticated USING (user_id = public.current_tenant())', t);
    EXECUTE format('CREATE POLICY own_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = public.current_tenant())', t);
    EXECUTE format('CREATE POLICY own_update ON public.%I FOR UPDATE TO authenticated USING (user_id = public.current_tenant()) WITH CHECK (user_id = public.current_tenant())', t);
    EXECUTE format('CREATE POLICY own_delete ON public.%I FOR DELETE TO authenticated USING (user_id = public.current_tenant())', t);
  END LOOP;
END $$;
