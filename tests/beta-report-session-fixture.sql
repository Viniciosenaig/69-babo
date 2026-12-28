-- Synthetic contract fixture, never run on Beta/production.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create schema beta_internal;
grant usage on schema auth,beta_internal to anon,authenticated,service_role;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create table auth.users(id uuid primary key,email text not null,email_confirmed_at timestamptz,is_anonymous boolean not null default false);
create table auth.mfa_factors(id uuid primary key,user_id uuid not null references auth.users, status text not null);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users,factor_id uuid references auth.mfa_factors,aal text,not_after timestamptz);
create table beta_internal.invites(email text primary key,active boolean not null,moderator boolean not null);
create table public.profiles(user_id uuid primary key references auth.users);
create table public.babo_staff_permissions(user_id uuid references auth.users,permission text,primary key(user_id,permission));
create table public.babo_reports(id uuid primary key default gen_random_uuid(),reporter_id uuid not null default auth.uid(), target_id uuid not null,category text not null,details text not null,status text not null default 'pending',created_at timestamptz default now());
create table beta_internal.report_audit(id uuid primary key default gen_random_uuid(),report_id uuid references public.babo_reports,decided_by uuid not null,old_status text not null,new_status text not null,reason text not null,created_at timestamptz default now());
alter table public.babo_reports enable row level security;
alter table public.babo_staff_permissions enable row level security;
alter table beta_internal.report_audit enable row level security;
grant select on public.babo_reports,public.profiles,public.babo_staff_permissions to authenticated;
grant insert(category,details,target_id) on public.babo_reports to authenticated;
CREATE OR REPLACE FUNCTION beta_internal.beta_status()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from auth.users u join beta_internal.invites i on i.email=lower(u.email)
   where u.id=(select auth.uid()) and i.active and u.email_confirmed_at is not null and not u.is_anonymous)
$function$;
revoke all on function beta_internal.beta_status() from public,anon,authenticated,service_role;
grant execute on function beta_internal.beta_status() to service_role,authenticated;

CREATE OR REPLACE FUNCTION public.beta_status()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select beta_internal.beta_status()
$function$;
revoke all on function public.beta_status() from public,anon,authenticated,service_role;
grant execute on function public.beta_status() to service_role,authenticated;

CREATE OR REPLACE FUNCTION beta_internal.beta_can_moderate()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select public.beta_status()
   and coalesce((select auth.jwt()->>'aal')='aal2',false)
   and exists(
     select 1 from public.babo_staff_permissions
     where user_id=(select auth.uid()) and permission='reports.review'
   )
   and exists(
     select 1 from auth.sessions s
     join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
     where s.user_id=(select auth.uid())
       and s.id::text=(select auth.jwt()->>'session_id')
       and s.aal='aal2'
       and (s.not_after is null or s.not_after>now())
       and f.status='verified'
   )
$function$;
revoke all on function beta_internal.beta_can_moderate() from public,anon,authenticated,service_role;
grant execute on function beta_internal.beta_can_moderate() to service_role,authenticated;

CREATE OR REPLACE FUNCTION public.beta_can_moderate()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select beta_internal.beta_can_moderate()
$function$;
revoke all on function public.beta_can_moderate() from public,anon,authenticated,service_role;
grant execute on function public.beta_can_moderate() to service_role,authenticated;

CREATE OR REPLACE FUNCTION beta_internal.babo_decide_report(p_report uuid, p_status text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare prev text;
begin
 if not public.beta_can_moderate() then raise exception 'Acesso de moderação requer autenticação em duas etapas' using errcode='42501'; end if;
 if p_status is null or p_status not in ('reviewing','resolved','dismissed') or p_reason is null or char_length(btrim(p_reason)) not between 5 and 1000 then
  raise exception 'Decisão ou justificativa inválida' using errcode='22023'; end if;
 select status into prev from public.babo_reports where id=p_report for update;
 if prev is null or prev not in ('pending','reviewing') or prev=p_status then raise exception 'Denúncia indisponível para esta transição' using errcode='22023'; end if;
 update public.babo_reports set status=p_status where id=p_report;
 insert into beta_internal.report_audit(report_id,decided_by,old_status,new_status,reason) values(p_report,auth.uid(),prev,p_status,btrim(p_reason));
end $function$;
revoke all on function beta_internal.babo_decide_report(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function beta_internal.babo_decide_report(uuid,text,text) to service_role,authenticated;

CREATE OR REPLACE FUNCTION public.babo_decide_report(p_report uuid, p_status text, p_reason text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 select beta_internal.babo_decide_report(p_report,p_status,p_reason)
$function$;
revoke all on function public.babo_decide_report(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.babo_decide_report(uuid,text,text) to service_role,authenticated;

create policy beta_report_read on public.babo_reports for select to authenticated using ((select beta_internal.beta_status()) and (reporter_id=(select auth.uid()) or (select beta_internal.beta_can_moderate())));
create policy beta_report_submit on public.babo_reports for insert to authenticated with check ((select beta_internal.beta_status()) and reporter_id=(select auth.uid()) and status='pending' and exists(select 1 from public.profiles where profiles.user_id=babo_reports.target_id));
insert into auth.users(id,email,email_confirmed_at) values('10000000-0000-4000-8000-000000000001','qa-moderator@example.test',now()),('10000000-0000-4000-8000-000000000002','qa-author@example.test',now()),('10000000-0000-4000-8000-000000000003','qa-other@example.test',now());
insert into beta_internal.invites values('qa-moderator@example.test',true,true),('qa-author@example.test',true,false),('qa-other@example.test',true,false);
insert into public.profiles select id from auth.users;
insert into public.babo_staff_permissions values('10000000-0000-4000-8000-000000000001','reports.review');
insert into auth.mfa_factors values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','verified');
insert into auth.sessions values('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','aal2',now()+interval '30 minutes'),('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',null,'aal1',now()+interval '30 minutes'),('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003',null,'aal1',now()+interval '30 minutes');
insert into public.babo_reports(id,reporter_id,target_id,category,details) values('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','underage','synthetic report');

