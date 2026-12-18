-- Official directory. No listing before launch or verified adult eligibility; opt-in required.
create table babo_internal.official_chat_discovery (
 user_id uuid primary key references auth.users(id) on delete cascade,
 opted_in_at timestamptz not null default now()
);
alter table babo_internal.official_chat_discovery enable row level security;
revoke all on babo_internal.official_chat_discovery from public,anon,authenticated;
create function babo_internal.official_chat_discoverable() returns boolean language sql stable security definer set search_path='' as $$
 select babo_internal.official_chat_ready() and exists(select 1 from babo_internal.official_chat_discovery d where d.user_id=auth.uid())
$$;
create function babo_internal.official_chat_set_discoverable(p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not babo_internal.official_chat_ready() or p_enabled is null then raise exception 'Chat indisponível' using errcode='42501';end if;
 if p_enabled then insert into babo_internal.official_chat_discovery(user_id) values(auth.uid()) on conflict do nothing;
 else delete from babo_internal.official_chat_discovery where user_id=auth.uid();end if;
 return p_enabled;
end $$;
create function babo_internal.official_chat_directory(p_search text) returns table(user_id uuid,username text,display_name text) language sql stable security definer set search_path='' as $$
 select p.user_id,p.username::text,p.display_name::text from babo_internal.official_chat_discovery d
 join public.profiles p on p.user_id=d.user_id
 where babo_internal.official_chat_ready() and p.user_id<>auth.uid() and p.username is not null
 and babo_internal.official_chat_eligible(p.user_id) and babo_internal.can_send_message(p.user_id)
 and char_length(coalesce(p_search,''))<=40
 and (strpos(lower(p.username::text),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(p.display_name,'')),lower(btrim(coalesce(p_search,''))))>0)
 order by p.username,p.user_id limit 50
$$;
create function public.babo_official_chat_directory(p_search text default '') returns table(user_id uuid,username text,display_name text) language sql stable security invoker set search_path='' as $$ select * from babo_internal.official_chat_directory(p_search) $$;
create function public.babo_official_chat_discoverable() returns boolean language sql stable security invoker set search_path='' as $$ select babo_internal.official_chat_discoverable() $$;
create function public.babo_official_chat_set_discoverable(p_enabled boolean) returns boolean language sql security invoker set search_path='' as $$ select babo_internal.official_chat_set_discoverable(p_enabled) $$;
revoke all on function babo_internal.official_chat_directory(text),babo_internal.official_chat_discoverable(),babo_internal.official_chat_set_discoverable(boolean),public.babo_official_chat_directory(text),public.babo_official_chat_discoverable(),public.babo_official_chat_set_discoverable(boolean) from public,anon,authenticated;
grant execute on function babo_internal.official_chat_directory(text),babo_internal.official_chat_discoverable(),babo_internal.official_chat_set_discoverable(boolean),public.babo_official_chat_directory(text),public.babo_official_chat_discoverable(),public.babo_official_chat_set_discoverable(boolean) to authenticated;
notify pgrst,'reload schema';