-- Extend the existing disposable media fixture to the actual text chat contract.
-- The stub and preseeded thread exist ONLY in this isolated database.
drop function public.beta_chat_request(uuid);
delete from public.beta_chat_threads where id='00000000-0000-4000-8000-000000000100';
alter table public.beta_chat_threads alter column id set default gen_random_uuid(),
 alter column state set default 'pending',
 add column created_at timestamptz not null default now(),
 add column decided_at timestamptz,
 add check(requester_id<>recipient_id),
 add check(state in ('pending','accepted','declined'));
create unique index beta_chat_pair on public.beta_chat_threads(least(requester_id,recipient_id),greatest(requester_id,recipient_id));
create index beta_chat_requester_idx on public.beta_chat_threads(requester_id,created_at desc);
create index beta_chat_recipient_idx on public.beta_chat_threads(recipient_id,created_at desc);
alter table public.beta_chat_messages add column reply_to uuid,
 add column created_at timestamptz not null default now(),
 add check(char_length(btrim(body)) between 1 and 2000),
 add unique(thread_id,id),
 add foreign key(thread_id,reply_to) references public.beta_chat_messages(thread_id,id) on delete cascade;
create index beta_chat_messages_sender_time on public.beta_chat_messages(sender_id,created_at desc);
create policy beta_chat_own_messages on public.beta_chat_messages for select to authenticated
 using(exists(select 1 from public.beta_chat_threads t where t.id=beta_chat_messages.thread_id and t.state='accepted'));
alter table public.babo_blocks enable row level security;
grant select,insert,delete on public.babo_blocks to authenticated;
create policy beta_own_block on public.babo_blocks for all to authenticated
 using(beta_internal.beta_status() and blocker_id=auth.uid())
 with check(beta_internal.beta_status() and blocker_id=auth.uid());
\i tests/beta-chat-text-original-fixture.sql
do $$declare f record;begin
 for f in select p.oid::regprocedure as sig,n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='beta_internal' and p.proname in ('chat_check','chat_decide','chat_enabled','chat_pair_allowed','chat_request','chat_send'))
 or (n.nspname='public' and p.proname in ('beta_chat_decide','beta_chat_ready','beta_chat_request','beta_chat_send'))
 loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
 if f.proname <> 'chat_check' then
  execute format('grant execute on function %s to authenticated',f.sig);
  if f.nspname='public' then execute format('grant execute on function %s to service_role',f.sig);end if;
 end if;
 end loop;
end$$;
