-- Disposable local PostgreSQL fixture: no provider, files, or real accounts.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create schema beta_internal;
create schema storage;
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
create table beta_internal.live_gift_lab_testers(user_id uuid primary key references auth.users(id));
create table beta_internal.chat_release(singleton boolean primary key,enabled boolean not null);
create table beta_internal.payout_lab_gifts(gift_id int primary key,coins int not null);
create table public.beta_chat_threads(id uuid primary key,requester_id uuid not null references auth.users(id),recipient_id uuid not null references auth.users(id),state text not null);
create table public.beta_chat_messages(id uuid primary key default gen_random_uuid(),thread_id uuid not null references public.beta_chat_threads(id),sender_id uuid not null references auth.users(id),body text not null);
alter table public.beta_chat_threads enable row level security;
alter table public.beta_chat_messages enable row level security;
create table storage.buckets(id text primary key,name text not null,public boolean not null,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,metadata jsonb,unique(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema auth,beta_internal,storage to authenticated,service_role;
grant execute on function auth.uid(),auth.jwt() to authenticated;
grant select,insert,delete on storage.objects to authenticated;
grant select on public.beta_chat_threads,public.beta_chat_messages to authenticated;
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000001','sender@example.test',now()),
 ('00000000-0000-4000-8000-000000000002','receiver@example.test',now()),
 ('00000000-0000-4000-8000-000000000003','outside@example.test',now());
insert into beta_internal.invites values ('sender@example.test',true),('receiver@example.test',true),('outside@example.test',false);
insert into public.profiles values ('00000000-0000-4000-8000-000000000001','king1'),('00000000-0000-4000-8000-000000000002','king2'),('00000000-0000-4000-8000-000000000003','qa_outside');
insert into beta_internal.live_gift_lab_testers select id from auth.users where email <> 'outside@example.test';
insert into beta_internal.chat_release values(true,true);
insert into beta_internal.payout_lab_gifts values(7,30),(10,100),(17,400),(18,500);
insert into public.beta_chat_threads values('00000000-0000-4000-8000-000000000100','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','accepted');
-- The test pre-seeds an accepted thread. This lightweight adapter only returns
-- that existing fixture; it is not a test of chat invitation creation.
create function public.beta_chat_request(p_other uuid) returns uuid language sql security definer set search_path='' as $$
 select id from public.beta_chat_threads where requester_id=auth.uid() and recipient_id=p_other and state='accepted'
$$;
revoke all on function public.beta_chat_request(uuid) from public;
grant execute on function public.beta_chat_request(uuid) to authenticated;
