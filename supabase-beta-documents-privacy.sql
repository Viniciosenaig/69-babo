begin;
create table public.babo_beta_document_acceptances (
 user_id uuid default auth.uid() not null references auth.users(id) on delete cascade,
 version text not null check(version='beta-docs-2026-12-18'),
 terms_accepted boolean not null check(terms_accepted),
 privacy_read boolean not null check(privacy_read),
 recorded_at timestamptz not null default now(),
 primary key(user_id,version)
);
alter table public.babo_beta_document_acceptances enable row level security;
revoke all on public.babo_beta_document_acceptances from public,anon,authenticated;
grant select on public.babo_beta_document_acceptances to authenticated;
grant insert(version,terms_accepted,privacy_read) on public.babo_beta_document_acceptances to authenticated;
create policy beta_documents_read_own on public.babo_beta_document_acceptances for select to authenticated using ((select auth.uid())=user_id);
create policy beta_documents_accept_own on public.babo_beta_document_acceptances for insert to authenticated with check ((select auth.uid())=user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create table public.babo_privacy_requests (
 id uuid primary key default gen_random_uuid(),
 user_id uuid default auth.uid() not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('access','correction','deletion','consent','information','other')),
 details text not null default '' check(char_length(details)<=1000),
 status text not null default 'received' check(status in ('received','reviewing','responded')),
 response text not null default '' check(char_length(response)<=2000),
 created_at timestamptz not null default now(),
 handled_at timestamptz,
 handled_by uuid references auth.users(id) on delete set null
);
alter table public.babo_privacy_requests enable row level security;
revoke all on public.babo_privacy_requests from public,anon,authenticated;
grant select on public.babo_privacy_requests to authenticated;
grant insert(kind,details) on public.babo_privacy_requests to authenticated;
grant update(status,response) on public.babo_privacy_requests to authenticated;
create policy privacy_request_own_read on public.babo_privacy_requests for select to authenticated using ((select auth.uid())=user_id);
create policy privacy_request_admin_read on public.babo_privacy_requests for select to authenticated using ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()));
create policy privacy_request_own_submit on public.babo_privacy_requests for insert to authenticated with check ((select auth.uid())=user_id and status='received' and response='' and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create policy privacy_request_admin_review on public.babo_privacy_requests for update to authenticated using ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()) and status in ('received','reviewing')) with check ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()) and status in ('reviewing','responded'));
create index babo_privacy_requests_user_time_idx on public.babo_privacy_requests(user_id,created_at desc);
create function babo_internal.privacy_request_limits() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or new.user_id<>auth.uid() then raise exception 'invalid request owner' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 691));
 if (select count(*) from public.babo_privacy_requests where user_id=new.user_id and created_at>now()-interval '1 hour')>=10 then raise exception 'privacy request rate limit' using errcode='P0001';end if;
 return new;
end $$;
revoke all on function babo_internal.privacy_request_limits() from public,anon,authenticated;
create trigger privacy_request_limit before insert on public.babo_privacy_requests for each row execute function babo_internal.privacy_request_limits();
create function babo_internal.stamp_privacy_response() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if not coalesce(public.is_admin(),false) or coalesce(auth.jwt()->>'aal','')<>'aal2' or auth.uid() is null then raise exception 'admin MFA required' using errcode='42501';end if;
 if new.status='responded' and char_length(trim(new.response))<10 then raise exception 'response required' using errcode='23514';end if;
 if new.status='reviewing' and new.response<>'' then raise exception 'response only when responding' using errcode='23514';end if;
 new.handled_by=auth.uid();new.handled_at=now();return new;
end $$;
revoke all on function babo_internal.stamp_privacy_response() from public,anon,authenticated;
create trigger stamp_privacy_response before update on public.babo_privacy_requests for each row execute function babo_internal.stamp_privacy_response();
commit;