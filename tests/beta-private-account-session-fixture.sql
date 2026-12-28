-- Disposable PostgreSQL privacy fixture. Requires the report fixture and #48.
alter table public.profiles add column username text unique;
alter table public.profiles add column display_name text;
alter table public.profiles add column bio text;
update public.profiles set username=case user_id when '10000000-0000-4000-8000-000000000001' then 'qa_moderator' when '10000000-0000-4000-8000-000000000002' then 'qa_author' else 'qa_other' end;
alter table public.profiles enable row level security;
grant insert(user_id,username,display_name,bio),update(user_id,username,display_name,bio) on public.profiles to authenticated;
create table public.babo_blocks(blocker_id uuid not null default auth.uid(),blocked_id uuid not null,primary key(blocker_id,blocked_id),check(blocker_id<>blocked_id));
alter table public.babo_blocks enable row level security;
grant select,delete on public.babo_blocks to authenticated;
grant insert(blocked_id) on public.babo_blocks to authenticated;
create table public.creator_posts(id uuid primary key default gen_random_uuid(),creator_id uuid not null,title text not null,description text not null default '',media_bucket text not null,media_path text not null,media_type text not null,price_coins integer not null default 0,status text not null default 'private',
 check(split_part(media_path,'/',1)=creator_id::text));
alter table public.creator_posts enable row level security;
grant select,delete on public.creator_posts to authenticated;
grant insert(creator_id,title,description,media_bucket,media_path,media_type,price_coins,status),update(title,description,price_coins) on public.creator_posts to authenticated;
create schema storage;
grant usage on schema storage to authenticated;
create table storage.buckets(id text primary key, public boolean not null);
insert into storage.buckets values('post-images',false),('post-videos',false),('beta-chat-media',false);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:greatest(cardinality(string_to_array(name,'/'))-1,0)] $$;
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets,name text not null,unique(bucket_id,name));
alter table storage.objects enable row level security;
grant select,insert,delete,update on storage.objects to authenticated;
CREATE OR REPLACE FUNCTION beta_internal.beta_profile_visible(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select public.beta_status() and (target=(select auth.uid()) or not exists(
 select 1 from public.babo_blocks where (blocker_id=(select auth.uid()) and blocked_id=target) or (blocked_id=(select auth.uid()) and blocker_id=target)))
$function$;
revoke all on function beta_internal.beta_profile_visible(uuid) from public,anon,authenticated,service_role;
grant execute on function beta_internal.beta_profile_visible(uuid) to service_role,authenticated;

CREATE OR REPLACE FUNCTION public.beta_profile_visible(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select beta_internal.beta_profile_visible(target)
$function$;
revoke all on function public.beta_profile_visible(uuid) from public,anon,authenticated,service_role;
grant execute on function public.beta_profile_visible(uuid) to service_role,authenticated;

CREATE OR REPLACE FUNCTION beta_internal.beta_own_block_for(p_username text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select b.blocked_id from public.babo_blocks b join public.profiles p on p.user_id=b.blocked_id
 where public.beta_status() and b.blocker_id=(select auth.uid()) and p.username=p_username
$function$;
revoke all on function beta_internal.beta_own_block_for(text) from public,anon,authenticated,service_role;
grant execute on function beta_internal.beta_own_block_for(text) to service_role,authenticated;

CREATE OR REPLACE FUNCTION public.beta_own_block_for(p_username text)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select beta_internal.beta_own_block_for(p_username)
$function$;
revoke all on function public.beta_own_block_for(text) from public,anon,authenticated,service_role;
grant execute on function public.beta_own_block_for(text) to service_role,authenticated;

create policy beta_own_block on public.babo_blocks for all to authenticated using ((select beta_internal.beta_status()) and blocker_id=(select auth.uid())) with check ((select beta_internal.beta_status()) and blocker_id=(select auth.uid()));
create policy beta_own_post_access on public.creator_posts for all to authenticated using ((select beta_internal.beta_status()) and creator_id=(select auth.uid())) with check ((select beta_internal.beta_status()) and creator_id=(select auth.uid()) and status='private' and price_coins=0);
create policy beta_profile_insert on public.profiles for insert to authenticated with check ((select beta_internal.beta_status()) and user_id=(select auth.uid()));
create policy beta_profile_read on public.profiles for select to authenticated using (beta_internal.beta_profile_visible(user_id));
create policy beta_profile_update on public.profiles for update to authenticated using ((select beta_internal.beta_status()) and user_id=(select auth.uid())) with check ((select beta_internal.beta_status()) and user_id=(select auth.uid()));
create policy beta_private_media_delete on storage.objects for delete to authenticated using ((select beta_internal.beta_status()) and bucket_id in ('post-images','post-videos') and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy beta_private_media_read on storage.objects for select to authenticated using ((select beta_internal.beta_status()) and bucket_id in ('post-images','post-videos') and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy beta_private_media_write on storage.objects for insert to authenticated with check ((select beta_internal.beta_status()) and bucket_id in ('post-images','post-videos') and (storage.foldername(name))[1]=(select auth.uid())::text);
-- An unrelated storage policy stands in for the separate chat subsystem.
create policy beta_chat_media_select on storage.objects for select to authenticated using (bucket_id='beta-chat-media' and false);
insert into public.creator_posts(id,creator_id,title,media_bucket,media_path,media_type) values
('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','Synthetic image','post-images','10000000-0000-4000-8000-000000000002/fixture.png','image'),
('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Synthetic video','post-videos','10000000-0000-4000-8000-000000000001/fixture.mp4','video');
insert into storage.objects(bucket_id,name) values
('post-images','10000000-0000-4000-8000-000000000002/fixture.png'),
('post-videos','10000000-0000-4000-8000-000000000001/fixture.mp4'),
('beta-chat-media','synthetic/unrelated');

