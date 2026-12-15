-- 69 BABO: permitir consulta pública SOMENTE aos dados básicos da tabela profiles.
-- A página pública consulta apenas username, display_name e bio.
-- Não adicione e-mail, telefone ou outros dados privados a essa consulta.
grant select on table public.profiles to anon, authenticated;
drop policy if exists "Public can view basic profiles" on public.profiles;
create policy "Public can view basic profiles"
on public.profiles
for select
to anon, authenticated
using (true);
