-- ONLY for isolated project 69 BABO Beta. Never apply to production.
-- Move existing privileged implementations, keeping their OIDs and RLS dependencies.
alter function public.beta_status() set schema beta_internal;
alter function public.beta_can_moderate() set schema beta_internal;
alter function public.beta_profile_visible(uuid) set schema beta_internal;
alter function public.beta_own_block_for(text) set schema beta_internal;
alter function public.babo_decide_report(uuid,text,text) set schema beta_internal;

-- No direct API access to private data; explicit function permissions only.
revoke all on schema beta_internal from public, anon, authenticated;
grant usage on schema beta_internal to authenticated, service_role;
revoke all on all tables in schema beta_internal from public, anon, authenticated;
alter table beta_internal.invites enable row level security;
alter table beta_internal.report_audit enable row level security;

create function public.beta_status() returns boolean
language sql stable security invoker set search_path='' as $$
 select beta_internal.beta_status()
$$;
create function public.beta_can_moderate() returns boolean
language sql stable security invoker set search_path='' as $$
 select beta_internal.beta_can_moderate()
$$;
create function public.beta_profile_visible(target uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select beta_internal.beta_profile_visible(target)
$$;
create function public.beta_own_block_for(p_username text) returns uuid
language sql stable security invoker set search_path='' as $$
 select beta_internal.beta_own_block_for(p_username)
$$;
create function public.babo_decide_report(p_report uuid,p_status text,p_reason text) returns void
language sql security invoker set search_path='' as $$
 select beta_internal.babo_decide_report(p_report,p_status,p_reason)
$$;

revoke all on function public.beta_status(),public.beta_can_moderate(),public.beta_profile_visible(uuid),public.beta_own_block_for(text),public.babo_decide_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.beta_status(),public.beta_can_moderate(),public.beta_profile_visible(uuid),public.beta_own_block_for(text),public.babo_decide_report(uuid,text,text) to authenticated,service_role;
revoke all on function beta_internal.beta_status(),beta_internal.beta_can_moderate(),beta_internal.beta_profile_visible(uuid),beta_internal.beta_own_block_for(text),beta_internal.babo_decide_report(uuid,text,text) from public,anon,authenticated;
grant execute on function beta_internal.beta_status(),beta_internal.beta_can_moderate(),beta_internal.beta_profile_visible(uuid),beta_internal.beta_own_block_for(text),beta_internal.babo_decide_report(uuid,text,text) to authenticated,service_role;
-- RLS policies continue referencing the same original function OIDs.
notify pgrst, 'reload schema';
