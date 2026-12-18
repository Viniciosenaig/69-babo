begin;
create table if not exists public.babo_follows (
 follower_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 followed_id uuid not null references public.profiles(user_id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(follower_id, followed_id),
 check(follower_id<>followed_id)
);
create index if not exists babo_follows_followed_idx on public.babo_follows(followed_id);
alter table public.babo_follows enable row level security;
revoke all on public.babo_follows from anon, authenticated;
grant select, insert, delete on public.babo_follows to authenticated;
create policy follow_own_read on public.babo_follows for select to authenticated using (follower_id=(select auth.uid()));
create policy follow_own_insert on public.babo_follows for insert to authenticated with check (follower_id=(select auth.uid()) and babo_internal.can_send_message(followed_id));
create policy follow_own_delete on public.babo_follows for delete to authenticated using (follower_id=(select auth.uid()));
alter table public.creator_posts add column if not exists requested_visibility text not null default 'private' check(requested_visibility in ('private','public_preview','gift_locked'));
create or replace function babo_internal.profile_social_stats(target_username text)
returns table(followers bigint, following bigint, posts bigint)
language sql stable security definer set search_path='' as $$
 select (select count(*) from public.babo_follows f where f.followed_id=p.user_id),
 (select count(*) from public.babo_follows f where f.follower_id=p.user_id),
 0::bigint
 from public.profiles p
 where p.username=target_username and auth.uid() is not null
 and (p.user_id=auth.uid() or babo_internal.can_send_message(p.user_id));
$$;
revoke all on function babo_internal.profile_social_stats(text) from public,anon;
grant execute on function babo_internal.profile_social_stats(text) to authenticated;
create or replace function public.babo_profile_social_stats(target_username text)
returns table(followers bigint, following bigint, posts bigint)
language sql stable security invoker set search_path='' as $$
 select * from babo_internal.profile_social_stats(target_username);
$$;
revoke all on function public.babo_profile_social_stats(text) from public,anon;
grant execute on function public.babo_profile_social_stats(text) to authenticated;
commit;