begin;
create table if not exists babo_internal.live_preview_presence (
 user_id uuid primary key references auth.users(id) on delete cascade,
 seen_at timestamptz not null default statement_timestamp()
);
alter table babo_internal.live_preview_presence enable row level security;
revoke all on babo_internal.live_preview_presence from public, anon, authenticated;
create index if not exists live_preview_presence_seen_idx on babo_internal.live_preview_presence(seen_at);
create or replace function babo_internal.preview_room_viewers(p_action text)
returns table(username text,display_name text,total_count bigint)
language plpgsql security definer set search_path='' as $$
declare caller uuid := auth.uid();
 founder constant uuid := 'db2e0c73-444a-4509-aa90-6954c3843ae9'::uuid;
begin
 if caller is null or p_action is null or p_action not in ('heartbeat','leave') then return; end if;
 if p_action='leave' then
  update babo_internal.live_preview_presence v set seen_at='epoch'::timestamptz where v.user_id=caller;
  return;
 end if;
 -- No activity record is kept for the founder; do not reveal their visit.
 if caller<>founder then
  if not exists(select 1 from public.profiles p where p.user_id=caller and p.username is not null)
    or exists(select 1 from public.babo_penalties p where p.target_id=caller and (p.kind='ban' or (p.kind='suspension' and p.expires_at>now())) and not exists(select 1 from public.babo_appeals a where a.penalty_id=p.id and a.status='accepted')) then return; end if;
  insert into babo_internal.live_preview_presence(user_id,seen_at) values(caller,statement_timestamp())
   on conflict(user_id) do update set seen_at=excluded.seen_at;
 end if;
 update babo_internal.live_preview_presence v set seen_at='epoch'::timestamptz where v.seen_at<statement_timestamp()-interval '90 seconds' and v.seen_at>'epoch'::timestamptz;
 return query
 select p.username,p.display_name,count(*) over()
 from babo_internal.live_preview_presence v join public.profiles p on p.user_id=v.user_id
 where v.user_id<>founder and p.username is not null and v.seen_at>=statement_timestamp()-interval '40 seconds'
 and (v.user_id=caller or babo_internal.can_send_message(v.user_id))
 and not exists(select 1 from public.babo_penalties x where x.target_id=v.user_id and (x.kind='ban' or (x.kind='suspension' and x.expires_at>now())) and not exists(select 1 from public.babo_appeals a where a.penalty_id=x.id and a.status='accepted'))
 order by p.username limit 200;
end $$;
revoke all on function babo_internal.preview_room_viewers(text) from public,anon;
grant execute on function babo_internal.preview_room_viewers(text) to authenticated;
create or replace function public.babo_preview_room_viewers(p_action text)
returns table(username text,display_name text,total_count bigint)
language sql security invoker set search_path='' as $$
 select * from babo_internal.preview_room_viewers(p_action);
$$;
revoke all on function public.babo_preview_room_viewers(text) from public,anon;
grant execute on function public.babo_preview_room_viewers(text) to authenticated;
commit;