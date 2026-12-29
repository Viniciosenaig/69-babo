-- BETA ONLY. Requires the already deployed moderation session patch.
-- Preserve the existing report schema, permissions, decisions and audit rows.
do $$begin
 if not exists(select 1 from pg_proc where oid='beta_internal.beta_can_moderate()'::regprocedure
   and md5(prosrc)='176e01050b1b31f1aa1381207658f4f7' and prosecdef
   and proowner='postgres'::regrole and proconfig=array['search_path=""']
   and proacl::text='{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}')
 or not exists(select 1 from pg_proc where oid='beta_internal.babo_decide_report(uuid,text,text)'::regprocedure
   and md5(prosrc)='ebb1e28c80d48000edf6954bf915d0d3' and prosecdef
   and proowner='postgres'::regrole and proconfig=array['search_path=""']
   and proacl::text='{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}')
 or not exists(select 1 from pg_policy where polrelid='public.babo_reports'::regclass
   and polname='beta_report_read' and polcmd='r' and polroles=array['authenticated'::regrole::oid]
   and pg_get_expr(polqual,polrelid) like '%beta_internal.beta_status()%')
 or not exists(select 1 from pg_policy where polrelid='public.babo_reports'::regclass
   and polname='beta_report_submit' and polcmd='a' and polroles=array['authenticated'::regrole::oid]
   and pg_get_expr(polwithcheck,polrelid) like '%beta_internal.beta_status()%')
 then raise exception 'Expected Beta moderation state not found'; end if;
end$$;

-- Read-only self-check. JWT identity MUST coincide with an extant session.
create function beta_internal.beta_report_session_ok()
returns boolean language sql stable security definer set search_path=''
as $$
 select coalesce(auth.jwt()->>'role'='authenticated',false)
 and exists(select 1 from auth.sessions s
   join auth.users u on u.id=s.user_id
   join beta_internal.invites i on i.email=lower(u.email)
   where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
     and (s.not_after is null or s.not_after>clock_timestamp())
     and i.active and u.email_confirmed_at is not null and not u.is_anonymous)
$$;
revoke all on function beta_internal.beta_report_session_ok() from public,anon,authenticated,service_role;
grant execute on function beta_internal.beta_report_session_ok() to authenticated;

create or replace function beta_internal.beta_can_moderate()
returns boolean language sql stable security definer set search_path=''
as $$
 select beta_internal.beta_report_session_ok()
   and coalesce(auth.jwt()->>'aal'='aal2',false)
   and exists(select 1 from auth.sessions s
     join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
     join auth.users u on u.id=s.user_id
     join beta_internal.invites i on i.email=lower(u.email)
     join public.babo_staff_permissions p on p.user_id=u.id and p.permission='reports.review'
     where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
       and s.aal='aal2' and f.status='verified' and i.active and i.moderator
       and u.email_confirmed_at is not null and not u.is_anonymous
       and (s.not_after is null or s.not_after>clock_timestamp()))
$$;

alter policy beta_report_read on public.babo_reports using (
  (select beta_internal.beta_report_session_ok()) and
  (reporter_id=(select auth.uid()) or (select beta_internal.beta_can_moderate()))
);
alter policy beta_report_submit on public.babo_reports with check (
  (select beta_internal.beta_report_session_ok()) and reporter_id=(select auth.uid())
  and status='pending' and exists(select 1 from public.profiles where profiles.user_id=babo_reports.target_id)
);

create or replace function beta_internal.babo_decide_report(p_report uuid,p_status text,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare prev text; actor uuid:=auth.uid(); session_until timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' or not public.beta_can_moderate() then
  raise exception 'Acesso de moderação requer autenticação em duas etapas' using errcode='42501'; end if;
 if p_status is null or p_status not in ('reviewing','resolved','dismissed') or p_reason is null or char_length(btrim(p_reason)) not between 5 and 1000 then
  raise exception 'Decisão ou justificativa inválida' using errcode='22023'; end if;
 -- Lock the target report first: a queued moderator may have been revoked.
 select status into prev from public.babo_reports where id=p_report for update;
 -- Lock every authorization row against concurrent mutation, and check the real clock.
 select s.not_after into session_until from auth.sessions s
   join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
   join auth.users u on u.id=s.user_id
   join beta_internal.invites i on i.email=lower(u.email)
   join public.babo_staff_permissions p on p.user_id=u.id and p.permission='reports.review'
   where s.user_id=actor and s.id::text=auth.jwt()->>'session_id'
     and s.aal='aal2' and f.status='verified' and i.active and i.moderator
     and u.email_confirmed_at is not null and not u.is_anonymous
   for share of s,f,u,i,p;
 if not found or (session_until is not null and session_until<=clock_timestamp())
   or not public.beta_can_moderate() then
  raise exception 'Acesso de moderação requer autenticação em duas etapas' using errcode='42501'; end if;
 if prev is null or prev not in ('pending','reviewing') or prev=p_status then raise exception 'Denúncia indisponível para esta transição' using errcode='22023'; end if;
 update public.babo_reports set status=p_status where id=p_report;
 insert into beta_internal.report_audit(report_id,decided_by,old_status,new_status,reason) values(p_report,actor,prev,p_status,btrim(p_reason));
 if session_until is not null and session_until<=clock_timestamp() then
  raise exception 'Sessão de moderação expirada' using errcode='42501'; end if;
end$$;

-- Do not accidentally enlarge the public API or expose the audit trail.
do $$begin
 if has_function_privilege('anon','beta_internal.beta_report_session_ok()','execute')
 or has_function_privilege('anon','public.babo_decide_report(uuid,text,text)','execute')
 or has_table_privilege('authenticated','public.babo_reports','UPDATE')
 or has_table_privilege('authenticated','beta_internal.report_audit','SELECT')
 or not exists(select 1 from pg_class where oid='public.babo_reports'::regclass and relrowsecurity)
 then raise exception 'Unexpected moderation privileges'; end if;
end$$;
