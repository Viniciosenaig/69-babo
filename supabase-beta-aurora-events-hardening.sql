-- Aurora Events hardening: only in the independently confirmed isolated Beta.
-- Move the privileged implementation out of public; keep the same public RPC contract.
do $$begin
 if current_setting('babo.monetizacao_beta_target',true) is distinct from 'qbqwppcpihcunmdbcodv'
 or to_regclass('beta_internal.invites') is null
 or to_regnamespace('babo_internal') is not null
 or to_regclass('public.bab_payouts') is not null
 or to_regclass('monetizacao_beta.event_release') is null
 or not exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
 or exists(select 1 from monetizacao_beta.event_release where enabled)
 or exists(select 1 from monetizacao_beta.mon_release where enabled)
 then raise exception 'Exclusivo ao Beta isolado com liberações fechadas'; end if;
end$$;
alter function public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid) set schema monetizacao_beta;
alter function monetizacao_beta.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid) rename to event_api;
revoke all on function monetizacao_beta.event_api(text,uuid,text,timestamptz,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function monetizacao_beta.event_api(text,uuid,text,timestamptz,uuid,uuid) to authenticated;
create function public.beta_aurora_events(p_action text default 'list',p_order uuid default null,p_title text default null,p_start timestamptz default null,p_event uuid default null,p_request uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
select monetizacao_beta.event_api(p_action,p_order,p_title,p_start,p_event,p_request)
$$;
revoke all on function public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid) to authenticated;
