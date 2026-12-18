begin;
alter table public.babo_identity_cases add column decision_scope text not null default 'identity' check(decision_scope in ('age','identity'));
alter table public.babo_identity_cases add column registry_match_confirmed boolean;
alter table public.babo_identity_cases add column holder_confirmed boolean;
alter table public.babo_identity_cases add column access_status text generated always as (
 case
   when environment<>'production' then 'test_only'
   when provider_outcome in ('expired','revoked') then 'expired'
   when adult_confirmed is false or provider_outcome='denied' or review_action='deny' then 'denied'
   when review_action='retry' or provider_outcome='retry' then 'retry_required'
   when provider_outcome='pending' then 'pending'
   when provider_outcome='completed' and decision_scope='age' and adult_confirmed is true and registry_match_confirmed is true and holder_confirmed is true then 'age_verified'
   when provider_outcome='completed' and decision_scope='identity' and adult_confirmed is true and document_confirmed is true and liveness_confirmed is true and face_match_confirmed is true then 'verified'
   else 'review_required'
 end
) stored;
alter policy identity_case_review_read on public.babo_identity_cases using ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()) and access_status in ('review_required','retry_required','denied'));
alter policy identity_case_review_update on public.babo_identity_cases using ((select auth.jwt()->>'aal')='aal2' and (select public.is_admin()) and access_status='review_required');
create or replace function babo_internal.stamp_identity_review() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user='authenticated' then
  if auth.uid() is null or coalesce(auth.jwt()->>'aal','')<>'aal2' or not coalesce(public.is_admin(),false) or old.access_status<>'review_required' or new.review_action is null or new.review_action not in ('retry','deny') then raise exception 'identity review not permitted' using errcode='42501';end if;
  new.reviewed_by=auth.uid();new.reviewed_at=now();
 end if;
 return new;
end $$;
create index babo_identity_cases_access_review_idx on public.babo_identity_cases(access_status,received_at);
commit;