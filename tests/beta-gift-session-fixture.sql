-- Disposable CI fixture. No Supabase credentials or real user data.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create schema beta_internal;
create table auth.users(id uuid primary key,email text not null,email_confirmed_at timestamptz,is_anonymous boolean not null default false);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),created_at timestamptz,updated_at timestamptz,not_after timestamptz,aal text);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create table beta_internal.invites(email text primary key,active boolean not null);
create function beta_internal.beta_status() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join beta_internal.invites i on i.email=lower(u.email)
 where u.id=(select auth.uid()) and i.active and u.email_confirmed_at is not null and not u.is_anonymous)
$$;
create table public.profiles(user_id uuid primary key references auth.users(id),username text unique not null);
create table public.babo_blocks(blocker_id uuid not null default auth.uid(),blocked_id uuid not null,primary key(blocker_id,blocked_id));
alter table public.babo_blocks enable row level security;
create policy own_block on public.babo_blocks for insert to authenticated with check(blocker_id=auth.uid());
grant usage on schema auth,beta_internal to authenticated,service_role;
grant execute on function auth.uid(),auth.jwt() to authenticated;
grant insert on public.babo_blocks to authenticated;
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000001','qa-author@example.test',now()),
 ('00000000-0000-4000-8000-000000000002','qa-moderator@example.test',now());
insert into beta_internal.invites values ('qa-author@example.test',false),('qa-moderator@example.test',false);
insert into public.profiles values ('00000000-0000-4000-8000-000000000001','qa_author'),('00000000-0000-4000-8000-000000000002','qa_moderator');
