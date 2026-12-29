create table beta_internal.asaas_static_qr_qa (
 id text primary key check (id='asaas-static-qr-qa-v1'),
 state text not null check (state in ('claimed','finished')),
 claimed_at timestamptz not null default now(),
 finished_at timestamptz,
 result jsonb check (result is null or jsonb_typeof(result)='object')
);
alter table beta_internal.asaas_static_qr_qa enable row level security;
alter table beta_internal.asaas_static_qr_qa force row level security;
revoke all on beta_internal.asaas_static_qr_qa from public,anon,authenticated,service_role;
grant select,insert,update on beta_internal.asaas_static_qr_qa to service_role;
create function public.asaas_static_qr_qa_claim() returns boolean
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into beta_internal.asaas_static_qr_qa(id,state) values('asaas-static-qr-qa-v1','claimed') on conflict(id) do nothing;
 get diagnostics n = row_count;
 return n=1;
end $$;
create function public.asaas_static_qr_qa_finish(p_result jsonb) returns boolean
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 update beta_internal.asaas_static_qr_qa set state='finished',finished_at=now(),result=p_result
 where id='asaas-static-qr-qa-v1' and state='claimed';
 get diagnostics n = row_count;
 return n=1;
end $$;
revoke all on function public.asaas_static_qr_qa_claim(),public.asaas_static_qr_qa_finish(jsonb) from public,anon,authenticated;
grant execute on function public.asaas_static_qr_qa_claim(),public.asaas_static_qr_qa_finish(jsonb) to service_role;