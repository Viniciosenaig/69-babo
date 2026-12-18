begin;
create or replace function babo_internal.is_admin_checked() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
 select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin'
 );
$$;
revoke all on function babo_internal.is_admin_checked() from public,anon;
grant execute on function babo_internal.is_admin_checked() to authenticated;
create or replace function public.is_admin() returns boolean
language sql stable security invoker set search_path='' as $$
 select babo_internal.is_admin_checked();
$$;
revoke all on function public.is_admin() from public,anon;
grant execute on function public.is_admin() to authenticated;

create or replace function babo_internal.decide_report_checked(p_report uuid,p_status text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare prior text; actor uuid:=auth.uid();
begin
 if actor is null or coalesce(auth.jwt()->>'aal','')<>'aal2' or not
 (actor='db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid or exists(select 1 from public.babo_staff_permissions where user_id=actor and permission='reports.review'))
 then raise exception 'Access denied'; end if;
 if p_status is null or p_status not in ('reviewing','resolved','dismissed') or p_reason is null or char_length(trim(p_reason)) not between 5 and 1000 then raise exception 'Invalid decision'; end if;
 select status into prior from public.babo_reports where id=p_report for update;
 if not found or prior not in ('pending','reviewing') or prior=p_status then raise exception 'Invalid transition'; end if;
 update public.babo_reports set status=p_status where id=p_report;
 insert into public.babo_report_decisions(report_id,actor_id,previous_status,new_status,reason) values(p_report,actor,prior,p_status,trim(p_reason));
end;
$$;
revoke all on function babo_internal.decide_report_checked(uuid,text,text) from public,anon;
grant execute on function babo_internal.decide_report_checked(uuid,text,text) to authenticated;
create or replace function public.babo_decide_report(p_report uuid,p_status text,p_reason text) returns void
language sql security invoker set search_path='' as $$
 select babo_internal.decide_report_checked(p_report,p_status,p_reason);
$$;
revoke all on function public.babo_decide_report(uuid,text,text) from public,anon;
grant execute on function public.babo_decide_report(uuid,text,text) to authenticated;
commit;