-- Migração 8: permite que o usuário crie e atualize a própria linha em profiles.
-- O onboarding usa upsert em profiles. Um upsert exige privilégio e política de INSERT,
-- mesmo quando a linha já existe (o trigger de cadastro normalmente já a criou).
-- A política só aceita linha com id = auth.uid(): nenhuma família cria perfil de outra.

GRANT INSERT ON public.profiles TO authenticated;

DROP POLICY IF EXISTS "own_insert" ON public.profiles;
CREATE POLICY "own_insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id);
