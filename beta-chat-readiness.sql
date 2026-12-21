-- Gate only; never activates messaging.
create or replace function public.beta_chat_ready()
returns boolean language sql stable security invoker set search_path = ''
as $$ select coalesce(beta_internal.beta_status() and beta_internal.chat_enabled(), false) $$;
revoke all on function public.beta_chat_ready() from public, anon, authenticated;
grant execute on function public.beta_chat_ready() to authenticated;