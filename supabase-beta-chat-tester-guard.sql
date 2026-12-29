-- Beta only; preserve the closed gate until role-impersonation tests pass.
create table if not exists beta_internal.chat_testers(
 user_id uuid primary key references auth.users(id) on delete cascade
);
alter table beta_internal.chat_testers enable row level security;
revoke all on beta_internal.chat_testers from public,anon,authenticated;
insert into beta_internal.chat_testers(user_id)
select t.user_id from beta_internal.live_gift_lab_testers t
join public.profiles p on p.user_id=t.user_id
where p.username in ('king1','king2')
on conflict do nothing;
do $$
begin
 if (select count(*) from beta_internal.chat_testers)<>2
 or not exists(select 1 from beta_internal.chat_testers t join public.profiles p on p.user_id=t.user_id where p.username='king1')
 or not exists(select 1 from beta_internal.chat_testers t join public.profiles p on p.user_id=t.user_id where p.username='king2')
 then raise exception 'Expected two homologated beta testers';end if;
end $$;
create or replace function beta_internal.chat_enabled()
returns boolean language sql stable security definer set search_path=''
as $$ select coalesce((select enabled from beta_internal.chat_release where singleton),false)
 and exists(select 1 from beta_internal.chat_testers where user_id=(select auth.uid())) $$;
create or replace function beta_internal.chat_pair_allowed(p_a uuid,p_b uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select coalesce((select auth.uid()) in (p_a,p_b),false) and p_a is not null and p_b is not null and p_a<>p_b
 and beta_internal.chat_enabled() and beta_internal.beta_status()
 and (select count(*) from beta_internal.chat_testers ct join auth.users u on u.id=ct.user_id
 join beta_internal.invites i on i.email=lower(u.email)
 where ct.user_id in(p_a,p_b) and i.active and u.email_confirmed_at is not null and not u.is_anonymous)=2
 and not exists(select 1 from public.babo_blocks b where (b.blocker_id=p_a and b.blocked_id=p_b) or (b.blocker_id=p_b and b.blocked_id=p_a))
 $$;
revoke all on function beta_internal.chat_pair_allowed(uuid,uuid) from public,anon,authenticated;
grant execute on function beta_internal.chat_pair_allowed(uuid,uuid) to authenticated;
create or replace function beta_internal.chat_check(p_other uuid)
returns void language plpgsql security definer set search_path=''
as $$
 declare actor uuid:=auth.uid(); released boolean;
 begin
  select enabled into released from beta_internal.chat_release where singleton for share;
  if released is distinct from true or not coalesce(beta_internal.chat_pair_allowed(actor,p_other),false)
  then raise exception 'Chat indisponível' using errcode='42501'; end if;
 end $$;
revoke all on function beta_internal.chat_check(uuid) from public,anon,authenticated;
drop policy if exists beta_chat_own_threads on public.beta_chat_threads;
create policy beta_chat_own_threads on public.beta_chat_threads for select to authenticated
using (((select auth.uid())=requester_id or (select auth.uid())=recipient_id)
 and beta_internal.chat_pair_allowed(requester_id,recipient_id));
-- Messages remain SELECT-only for participants, through the parent thread RLS.
revoke insert,update,delete on public.beta_chat_threads,public.beta_chat_messages from anon,authenticated;
