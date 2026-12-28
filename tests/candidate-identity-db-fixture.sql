-- Disposable fixture for official candidate migrations. Never load into an attached database.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;create schema storage;create schema babo_internal;
grant usage on schema auth,storage,babo_internal to anon,authenticated,service_role;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean not null default false);
create table auth.mfa_factors(id uuid primary key,user_id uuid references auth.users,status text not null);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users,factor_id uuid references auth.mfa_factors,aal text,not_after timestamptz);
create table public.user_roles(user_id uuid references auth.users,role text,primary key(user_id,role));
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')$$;
revoke all on function public.is_admin() from public,anon;grant execute on function public.is_admin() to authenticated,service_role;
create table public.creator_posts(id uuid primary key default gen_random_uuid(),creator_id uuid not null);
create table public.posts(id uuid primary key default gen_random_uuid(),creator_id uuid not null);
create table public.bab_payouts(id uuid primary key default gen_random_uuid(),creator_id uuid not null,status text default 'pending');
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null);
alter table public.creator_posts enable row level security;alter table public.posts enable row level security;alter table public.bab_payouts enable row level security;alter table storage.objects enable row level security;
-- Deliberately permissive baseline: identity/release restrictions must still win.
create policy fixture_creator_posts on public.creator_posts for all to authenticated using(true) with check(true);
create policy fixture_posts on public.posts for all to authenticated using(true) with check(true);
create policy fixture_storage on storage.objects for all to authenticated using(true) with check(true);
grant select,insert,update on public.creator_posts,public.posts,storage.objects to authenticated,service_role;
grant select,insert,update on public.bab_payouts to service_role;
-- Synthetic users and sessions, no identity evidence is collected from a person.
insert into auth.users select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,now(),false from generate_series(1,12) n;
insert into public.user_roles values('10000000-0000-4000-8000-000000000001','admin');
insert into auth.mfa_factors values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','verified');
insert into auth.sessions(id,user_id,factor_id,aal,not_after) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','aal2',now()+interval '30 minutes'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',null,'aal1',now()+interval '30 minutes'),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003',null,'aal1',now()+interval '30 minutes');
