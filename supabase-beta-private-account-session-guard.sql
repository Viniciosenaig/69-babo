-- BETA ONLY. Require current membership/session on private posts, media,
-- profiles and blocks. Reuse the tested report session predicate (#48).
-- No new grants, public bucket, content states or media processing.
do $$
declare expected record; pol record;
begin
 if not exists(select 1 from pg_proc where oid='beta_internal.beta_report_session_ok()'::regprocedure
   and md5(prosrc)='92f7dff7a7567df0a32fd7e58cd80623' and prosecdef
   and proowner='postgres'::regrole and proconfig=array['search_path=""']
   and proacl::text='{postgres=X/postgres,authenticated=X/postgres}') then raise exception 'Missing tested session guard';end if;
 if not exists(select 1 from pg_proc where oid='beta_internal.beta_profile_visible(uuid)'::regprocedure
   and md5(prosrc)='b3e4f7a4c8d10be9d4de1ae976b92fa3' and prosecdef
   and proowner='postgres'::regrole and proconfig=array['search_path=""']
   and proacl::text='{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}')
 or not exists(select 1 from pg_proc where oid='beta_internal.beta_own_block_for(text)'::regprocedure
   and md5(prosrc)='d281d095115f1d10250d5ead853602f9' and prosecdef
   and proowner='postgres'::regrole and proconfig=array['search_path=""']
   and proacl::text='{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}') then raise exception 'Unexpected Beta profile/block state';end if;
 for expected in select * from (values
 ('public','creator_posts','beta_own_post_access','ALL'),
 ('public','profiles','beta_profile_insert','INSERT'),
 ('public','profiles','beta_profile_read','SELECT'),
 ('public','profiles','beta_profile_update','UPDATE'),
 ('public','babo_blocks','beta_own_block','ALL'),
 ('storage','objects','beta_private_media_delete','DELETE'),
 ('storage','objects','beta_private_media_read','SELECT'),
 ('storage','objects','beta_private_media_write','INSERT')
 ) v(ns,tbl,policy,command) loop
  select * into pol from pg_catalog.pg_policies where schemaname=expected.ns and tablename=expected.tbl and policyname=expected.policy;
  if not found or pol.cmd<>expected.command or pol.roles<>array['authenticated'::name] or pol.permissive<>'PERMISSIVE'
    or (coalesce(pol.qual,'')||coalesce(pol.with_check,'')) not like (case when expected.policy='beta_profile_read' then '%beta_internal.beta_profile_visible%' else '%beta_internal.beta_status%' end)
  then raise exception 'Expected Beta policy missing or changed: %',expected.policy;end if;
 end loop;
 if (select count(*) from pg_catalog.pg_policies where schemaname='public' and tablename in ('profiles','creator_posts','babo_blocks'))<>5
 or (select count(*) from storage.buckets where id in ('post-images','post-videos') and public=false)<>2
 or exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname not in ('beta_private_media_delete','beta_private_media_read','beta_private_media_write','beta_chat_media_delete','beta_chat_media_insert','beta_chat_media_select')) then
   raise exception 'Unexpected policy/bucket exposure';end if;
end$$;

-- Reuse existing helper without inventing a second authorization rule.
-- A valid target must still be an invited, confirmed, non-anonymous member.
create or replace function beta_internal.beta_profile_visible(target uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select beta_internal.beta_report_session_ok()
 and exists(select 1 from auth.users u join beta_internal.invites i on i.email=lower(u.email)
   where u.id=target and i.active and u.email_confirmed_at is not null and not u.is_anonymous)
 and (target=auth.uid() or not exists(
  select 1 from public.babo_blocks where (blocker_id=auth.uid() and blocked_id=target) or (blocked_id=auth.uid() and blocker_id=target)))
$$;

-- Allow an active member to remove their own block even if the other user
-- has left the beta; never return information after the actor logs out.
create or replace function beta_internal.beta_own_block_for(p_username text)
returns uuid language sql stable security definer set search_path=''
as $$
 select b.blocked_id from public.babo_blocks b join public.profiles p on p.user_id=b.blocked_id
 where beta_internal.beta_report_session_ok() and b.blocker_id=auth.uid() and p.username=p_username
$$;

alter policy beta_profile_insert on public.profiles with check ((select beta_internal.beta_report_session_ok()) and user_id=(select auth.uid()));
alter policy beta_profile_update on public.profiles using ((select beta_internal.beta_report_session_ok()) and user_id=(select auth.uid())) with check ((select beta_internal.beta_report_session_ok()) and user_id=(select auth.uid()));
-- Existing beta_profile_read policy calls the replaced helper above.
alter policy beta_own_block on public.babo_blocks using ((select beta_internal.beta_report_session_ok()) and blocker_id=(select auth.uid())) with check ((select beta_internal.beta_report_session_ok()) and blocker_id=(select auth.uid()));
alter policy beta_own_post_access on public.creator_posts using ((select beta_internal.beta_report_session_ok()) and creator_id=(select auth.uid())) with check ((select beta_internal.beta_report_session_ok()) and creator_id=(select auth.uid()) and status='private' and price_coins=0);
alter policy beta_private_media_delete on storage.objects using ((select beta_internal.beta_report_session_ok()) and bucket_id in ('post-images','post-videos') and (storage.foldername(name))[1]=(select auth.uid())::text);
alter policy beta_private_media_read on storage.objects using ((select beta_internal.beta_report_session_ok()) and bucket_id in ('post-images','post-videos') and (storage.foldername(name))[1]=(select auth.uid())::text);
alter policy beta_private_media_write on storage.objects with check ((select beta_internal.beta_report_session_ok()) and bucket_id in ('post-images','post-videos') and (storage.foldername(name))[1]=(select auth.uid())::text);

do $$begin
 if (select count(*) from storage.buckets where id in ('post-images','post-videos') and not public)<>2
 or exists(select 1 from pg_class where oid in ('storage.objects'::regclass,'public.creator_posts'::regclass,'public.profiles'::regclass,'public.babo_blocks'::regclass) and not relrowsecurity)
 or has_function_privilege('anon','public.beta_profile_visible(uuid)','execute')
 or has_function_privilege('anon','public.beta_own_block_for(text)','execute')
 or has_table_privilege('anon','public.creator_posts','select')
 then raise exception 'Unexpected private account privileges';end if;
end$$;
