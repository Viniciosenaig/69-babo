-- Release CANDIDATE, not a production migration authorization.
-- Depends on identity cases, age scope, safety acknowledgements and request
-- migrations. Never create/approve provider evidence or lift a release hold.
begin;
create function babo_internal.identity_member_session_ok()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.jwt()->>'role'='authenticated',false)
 and exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
   where u.id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
    and u.email_confirmed_at is not null and not u.is_anonymous
    and (s.not_after is null or s.not_after>clock_timestamp()))
$$;
revoke all on function babo_internal.identity_member_session_ok() from public,anon,authenticated,service_role;
grant execute on function babo_internal.identity_member_session_ok() to authenticated;

create function babo_internal.identity_review_session_ok()
returns boolean language sql stable security definer set search_path='' as $$
 select babo_internal.identity_member_session_ok()
 and coalesce(auth.jwt()->>'aal'='aal2',false)
 and coalesce(public.is_admin(),false)
 and exists(select 1 from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
  where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id' and s.aal='aal2'
   and f.status='verified' and (s.not_after is null or s.not_after>clock_timestamp()))
$$;
revoke all on function babo_internal.identity_review_session_ok() from public,anon,authenticated,service_role;
grant execute on function babo_internal.identity_review_session_ok() to authenticated;

-- UPDATE first locks the identity case. The trigger then calls this helper;
-- lock the actual session, MFA factor, user and staff grant before acting.
-- A valid staff session can only request retry/deny, never approve evidence.
create function babo_internal.identity_review_decision_guard()
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare until_ timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' or not babo_internal.identity_review_session_ok() then return false;end if;
 select s.not_after into until_ from auth.sessions s
  join auth.users u on u.id=s.user_id
  join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
  join public.user_roles r on r.user_id=s.user_id and r.role='admin'
  where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id' and s.aal='aal2'
   and f.status='verified' and u.email_confirmed_at is not null and not u.is_anonymous
  for share of s,u,f,r;
 return found and (until_ is null or until_>clock_timestamp()) and babo_internal.identity_review_session_ok();
end$$;
revoke all on function babo_internal.identity_review_decision_guard() from public,anon,authenticated,service_role;
grant execute on function babo_internal.identity_review_decision_guard() to authenticated;

alter policy identity_case_own_read on public.babo_identity_cases using ((select babo_internal.identity_member_session_ok()) and user_id=(select auth.uid()));
alter policy identity_case_review_read on public.babo_identity_cases using ((select babo_internal.identity_review_session_ok()) and access_status in ('review_required','retry_required','denied'));
alter policy identity_case_review_update on public.babo_identity_cases using ((select babo_internal.identity_review_session_ok()) and access_status='review_required') with check ((select babo_internal.identity_review_session_ok()) and review_action in ('retry','deny'));
create or replace function babo_internal.stamp_identity_review()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user='authenticated' then
  if not babo_internal.identity_review_decision_guard() or old.access_status<>'review_required'
    or new.review_action is null or new.review_action not in ('retry','deny') then
   raise exception 'identity review not permitted' using errcode='42501';end if;
  new.reviewed_by=auth.uid();new.reviewed_at=clock_timestamp();
 end if;
 return new;
end$$;

alter policy identity_request_own_read on public.babo_identity_requests using ((select babo_internal.identity_member_session_ok()) and user_id=(select auth.uid()));
alter policy identity_request_own_cancel on public.babo_identity_requests using ((select babo_internal.identity_member_session_ok()) and user_id=(select auth.uid()));
alter policy identity_request_own_submit on public.babo_identity_requests with check (
 (select babo_internal.identity_member_session_ok()) and user_id=(select auth.uid()) and exists(select 1 from public.babo_safety_acknowledgements a where a.user_id=(select auth.uid()) and a.version='beta-safety-2026-12-18' and a.adult_declared and a.content_rules_accepted));
alter policy safety_ack_read_own on public.babo_safety_acknowledgements using ((select babo_internal.identity_member_session_ok()) and user_id=(select auth.uid()));
alter policy safety_ack_insert_own on public.babo_safety_acknowledgements with check ((select babo_internal.identity_member_session_ok()) and user_id=(select auth.uid()));
-- No bypass of the existing provider evidence, hold, or review-only columns.
do $$begin
 if has_column_privilege('authenticated','public.babo_identity_cases','adult_confirmed','update')
 or has_column_privilege('authenticated','public.babo_identity_cases','provider_outcome','update')
 or has_table_privilege('authenticated','public.babo_identity_cases','insert')
 or has_function_privilege('anon','babo_internal.identity_review_decision_guard()','execute')
 or (select count(*) from pg_policies where schemaname='public' and tablename in ('posts','creator_posts') and policyname in ('babo_creator_posts_release_hold_insert','babo_creator_posts_release_hold_update','babo_legacy_posts_release_hold_insert','babo_legacy_posts_release_hold_update') and permissive='RESTRICTIVE' and with_check='false')<>4
 or (select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('babo_creator_media_release_hold_insert','babo_creator_media_release_hold_update') and permissive='RESTRICTIVE')<>2 then raise exception 'Unsafe identity candidate privileges or missing media holds';end if;
end$$;
commit;
