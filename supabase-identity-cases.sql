begin;
create table public.babo_identity_cases (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null unique references auth.users(id) on delete cascade,
 provider text not null check (char_length(provider) between 1 and 40),
 provider_session_id text not null check (char_length(provider_session_id) between 1 and 150),
 environment text not null check (environment in ('sandbox','production')),
 provider_outcome text not null check (provider_outcome in ('pending','completed','in_review','retry','denied','expired','revoked')),
 adult_confirmed boolean,
 document_confirmed boolean,
 liveness_confirmed boolean,
 face_match_confirmed boolean,
 review_action text check (review_action in ('retry','deny')),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null,
 received_at timestamptz not null default now(),
 unique(provider,provider_session_id),
 status text generated always as (
  case
   when environment<>'production' then 'test_only'
   when provider_outcome in ('expired','revoked') then 'expired'
   when adult_confirmed is false or provider_outcome='denied' or review_action='deny' then 'denied'
   when review_action='retry' or provider_outcome='retry' then 'retry_required'
   when provider_outcome='pending' then 'pending'
   when provider_outcome='completed' and adult_confirmed is true and document_confirmed is true and liveness_confirmed is true and face_match_confirmed is true then 'verified'
   else 'review_required'
  end
 ) stored
);
alter table public.babo_identity_cases enable row level security;
revoke all on public.babo_identity_cases from public,anon,authenticated;
grant select on public.babo_identity_cases to authenticated;
grant update(review_action) on public.babo_identity_cases to authenticated;
grant select,insert,update,delete on public.babo_identity_cases to service_role;
create policy identity_case_own_read on public.babo_identity_cases for select to authenticated using ((select auth.uid())=user_id);
create policy identity_case_review_read on public.babo_identity_cases for select to authenticated using ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()) and status in ('review_required','retry_required','denied'));
create policy identity_case_review_update on public.babo_identity_cases for update to authenticated using ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()) and status='review_required') with check ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()) and review_action in ('retry','deny'));
create function babo_internal.stamp_identity_review() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user='authenticated' then
  if auth.uid() is null or coalesce(auth.jwt()->>'aal','')<>'aal2' or not coalesce(public.is_admin(),false) or old.status<>'review_required' or new.review_action is null or new.review_action not in ('retry','deny') then
   raise exception 'identity review not permitted' using errcode='42501';
  end if;
  new.reviewed_by=auth.uid();new.reviewed_at=now();
 end if;
 return new;
end $$;
revoke all on function babo_internal.stamp_identity_review() from public,anon,authenticated;
create trigger stamp_identity_review before update on public.babo_identity_cases for each row execute function babo_internal.stamp_identity_review();
create index babo_identity_cases_review_idx on public.babo_identity_cases(status,received_at);
commit;