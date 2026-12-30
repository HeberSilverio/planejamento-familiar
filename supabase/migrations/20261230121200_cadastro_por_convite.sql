-- Migração 12: cadastro direto pelo link de convite.

-- 1) Dados mínimos do convite para a tela de cadastro (quem chega ainda não tem sessão).
--    Só responde a quem tem o token, e só para convite pendente e dentro do prazo.
CREATE OR REPLACE FUNCTION public.get_invitation_info(p_token uuid)
RETURNS TABLE (email text, family_name text, inviter_name text, has_account boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT i.email,
         COALESCE(s.family_name, ''),
         COALESCE(p.name, ''),
         EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(i.email))
  FROM public.family_invitations i
  LEFT JOIN public.profiles p ON p.id = i.user_id
  LEFT JOIN public.user_settings s ON s.user_id = i.user_id
  WHERE i.token = p_token AND i.accepted_at IS NULL AND i.expires_at > now()
$$;
REVOKE ALL ON FUNCTION public.get_invitation_info(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.get_invitation_info(uuid) TO anon, authenticated;

-- 2) Conta nova criada pelo link entra na família quando o e-mail está confirmado.
--    Nunca impede o cadastro: se o convite não vale para este e-mail, não faz nada.
CREATE OR REPLACE FUNCTION public.join_family_on_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  inv public.family_invitations;
BEGIN
  IF NEW.email_confirmed_at IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO inv FROM public.family_invitations i
    WHERE i.token::text = NEW.raw_user_meta_data ->> 'invite_token'
      AND lower(i.email) = lower(NEW.email)
      AND i.accepted_at IS NULL AND i.expires_at > now();
  IF NOT FOUND OR inv.user_id = NEW.id THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.family_memberships (member_id, family_id, member_name, member_email, role)
    VALUES (NEW.id, inv.user_id, COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''), lower(NEW.email), inv.role)
    ON CONFLICT (member_id) DO NOTHING;
  UPDATE public.family_invitations SET accepted_at = now() WHERE id = inv.id;
  UPDATE public.profiles SET onboarding_completed_at = COALESCE(onboarding_completed_at, now()) WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

-- O nome vem depois de "on_auth_user_created" em ordem alfabética: o perfil já existe.
DROP TRIGGER IF EXISTS on_auth_user_invited ON auth.users;
CREATE TRIGGER on_auth_user_invited AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.join_family_on_signup();
