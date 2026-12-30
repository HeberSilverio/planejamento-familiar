-- Migração 11: ao entrar em uma família, os dados próprios do convidado são apagados.
-- Atenção: a exclusão é definitiva e acontece só depois de todas as validações do convite.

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
  t text;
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

  IF EXISTS (SELECT 1 FROM public.family_memberships WHERE member_id = me) THEN
    RAISE EXCEPTION 'Você já é membro de uma família. Peça para ser removido antes de entrar em outra';
  END IF;

  -- Quem já é titular de uma família com membros não pode ser absorvido por outra.
  IF EXISTS (SELECT 1 FROM public.family_memberships WHERE family_id = me) THEN
    RAISE EXCEPTION 'Esta conta já tem membros e não pode entrar em outra família';
  END IF;

  SELECT p.name INTO me_name FROM public.profiles p WHERE p.id = me;

  INSERT INTO public.family_memberships (member_id, family_id, member_name, member_email, role)
    VALUES (me, inv.user_id, COALESCE(me_name, ''), me_email, inv.role);

  -- Os dados que a pessoa cadastrou na conta própria são descartados de forma definitiva:
  -- na nova família ela cadastra de novo a parte que lhe cabe. Perfil e configurações ficam.
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.column_name = 'user_id'
      AND c.table_name NOT IN ('profiles', 'user_settings')
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE user_id = $1', t) USING me;
  END LOOP;

  UPDATE public.family_invitations SET accepted_at = now() WHERE id = inv.id;

  -- Membro não passa pelo onboarding: a família já existe.
  UPDATE public.profiles SET onboarding_completed_at = COALESCE(onboarding_completed_at, now()) WHERE id = me;
END;
$$;
REVOKE ALL ON FUNCTION public.accept_invitation(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid) TO authenticated;
