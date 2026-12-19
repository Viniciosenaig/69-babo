-- 69 BABO: executar somente no banco oficial após validar schema e fixtures.
create or replace function babo_internal.active_aal2_session()
returns boolean language sql stable security definer set search_path to ''
as $function$
 select coalesce(auth.jwt()->>'aal','')='aal2'
 and auth.uid() is not null
 and exists (
   select 1 from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
   where s.id=case when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   then (auth.jwt()->>'session_id')::uuid else null end
     and s.user_id=auth.uid() and s.aal='aal2'
     and (s.not_after is null or s.not_after>now()) and f.status='verified'
 );
$function$;
revoke all on function babo_internal.active_aal2_session() from public, anon;
grant execute on function babo_internal.active_aal2_session() to authenticated;

alter policy "babo_owner_payout_read" on "public"."bab_payouts" using (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session())));
alter policy "babo_payout_cross_account_mfa" on "public"."bab_payouts" using (((creator_id = ( SELECT auth.uid() AS uid)) OR ((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session()))));
alter policy "appeal_read" on "public"."babo_appeals" using (((appellant_id = ( SELECT auth.uid() AS uid)) OR ((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session()))));
alter policy "owner_appeal_decide" on "public"."babo_appeals" using (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session()) AND (status = ANY (ARRAY['pending'::text, 'reviewing'::text])))) with check (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session()) AND (status = ANY (ARRAY['accepted'::text, 'rejected'::text]))));
alter policy "owner_level_read" on "public"."babo_creator_levels" using (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session())));
alter policy "owner_level_update" on "public"."babo_creator_levels" using (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session()))) with check (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session())));
alter policy "identity_case_review_read" on "public"."babo_identity_cases" using (((select babo_internal.active_aal2_session()) AND ( SELECT is_admin() AS is_admin) AND (access_status = ANY (ARRAY['review_required'::text, 'retry_required'::text, 'denied'::text]))));
alter policy "identity_case_review_update" on "public"."babo_identity_cases" using (((select babo_internal.active_aal2_session()) AND ( SELECT is_admin() AS is_admin) AND (access_status = 'review_required'::text))) with check (((select babo_internal.active_aal2_session()) AND ( SELECT is_admin() AS is_admin) AND (review_action = ANY (ARRAY['retry'::text, 'deny'::text]))));
alter policy "penalty_issue" on "public"."babo_penalties" with check (((actor_id = ( SELECT auth.uid() AS uid)) AND (select babo_internal.active_aal2_session()) AND ((kind <> 'suspension'::text) OR (expires_at <= (created_at + '30 days'::interval))) AND ((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) OR ((kind = ANY (ARRAY['warning'::text, 'suspension'::text])) AND (EXISTS ( SELECT 1
   FROM babo_staff_permissions p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.permission =
        CASE
            WHEN (babo_penalties.kind = 'warning'::text) THEN 'users.warn'::text
            ELSE 'users.suspend'::text
        END))))))));
alter policy "penalty_read" on "public"."babo_penalties" using (((target_id = ( SELECT auth.uid() AS uid)) OR ((select babo_internal.active_aal2_session()) AND ((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) OR (actor_id = ( SELECT auth.uid() AS uid))))));
alter policy "privacy_request_admin_read" on "public"."babo_privacy_requests" using (((select babo_internal.active_aal2_session()) AND ( SELECT is_admin() AS is_admin)));
alter policy "privacy_request_admin_review" on "public"."babo_privacy_requests" using (((select babo_internal.active_aal2_session()) AND ( SELECT is_admin() AS is_admin) AND (status = ANY (ARRAY['received'::text, 'reviewing'::text])))) with check (((select babo_internal.active_aal2_session()) AND ( SELECT is_admin() AS is_admin) AND (status = ANY (ARRAY['reviewing'::text, 'responded'::text]))));
alter policy "owner_read_decisions" on "public"."babo_report_decisions" using (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session())));
alter policy "report_read" on "public"."babo_reports" using (((reporter_id = ( SELECT auth.uid() AS uid)) OR ((select babo_internal.active_aal2_session()) AND ((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) OR (EXISTS ( SELECT 1
   FROM babo_staff_permissions p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.permission = 'reports.review'::text))))))));
alter policy "owner_audit_read" on "public"."babo_staff_audit" using (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session())));
alter policy "owner_grant" on "public"."babo_staff_permissions" with check (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session())));
alter policy "owner_revoke" on "public"."babo_staff_permissions" using (((( SELECT auth.uid() AS uid) = 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid) AND (select babo_internal.active_aal2_session())));

CREATE OR REPLACE FUNCTION babo_internal.decide_report_checked(p_report uuid, p_status text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare prior text; actor uuid:=auth.uid();
begin
 if actor is null or not babo_internal.active_aal2_session() or not
 (actor='db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid or exists(select 1 from public.babo_staff_permissions where user_id=actor and permission='reports.review'))
 then raise exception 'Access denied'; end if;
 if p_status is null or p_status not in ('reviewing','resolved','dismissed') or p_reason is null or char_length(trim(p_reason)) not between 5 and 1000 then raise exception 'Invalid decision'; end if;
 select status into prior from public.babo_reports where id=p_report for update;
 if not found or prior not in ('pending','reviewing') or prior=p_status then raise exception 'Invalid transition'; end if;
 update public.babo_reports set status=p_status where id=p_report;
 insert into public.babo_report_decisions(report_id,actor_id,previous_status,new_status,reason) values(p_report,actor,prior,p_status,trim(p_reason));
end;
$function$
;

CREATE OR REPLACE FUNCTION babo_internal.stamp_identity_review()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if current_user='authenticated' then
  if auth.uid() is null or not babo_internal.active_aal2_session() or not coalesce(public.is_admin(),false) or old.access_status<>'review_required' or new.review_action is null or new.review_action not in ('retry','deny') then raise exception 'identity review not permitted' using errcode='42501';end if;
  new.reviewed_by=auth.uid();new.reviewed_at=now();
 end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION babo_internal.stamp_privacy_response()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if not coalesce(public.is_admin(),false) or not babo_internal.active_aal2_session() or auth.uid() is null then raise exception 'admin MFA required' using errcode='42501';end if;
 if new.status='responded' and char_length(trim(new.response))<10 then raise exception 'response required' using errcode='23514';end if;
 if new.status='reviewing' and new.response<>'' then raise exception 'response only when responding' using errcode='23514';end if;
 new.handled_by=auth.uid();new.handled_at=now();return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.babo_owner_payout_list()
 RETURNS TABLE(id uuid, creator_id uuid, amount_cents bigint, status text, requested_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select p.id,p.creator_id,p.amount_cents::bigint,p.status::text,p.requested_at from public.bab_payouts p where (select auth.uid())='db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid and (select babo_internal.active_aal2_session()) order by p.requested_at desc limit 100 $function$
;
