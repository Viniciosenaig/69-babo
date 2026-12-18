begin;
create function babo_internal.require_verified_content_creator() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.babo_identity_cases c where c.user_id=new.creator_id and c.environment='production' and c.decision_scope='identity' and c.access_status='verified') then
  raise exception 'creator identity verification required' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function babo_internal.require_verified_content_creator() from public,anon,authenticated;
create trigger aaa_babo_require_creator_identity before insert on public.creator_posts for each row execute function babo_internal.require_verified_content_creator();
create trigger aaa_babo_require_creator_identity before insert on public.posts for each row execute function babo_internal.require_verified_content_creator();
create policy babo_creator_identity_for_media on storage.objects as restrictive for insert to authenticated with check (bucket_id not in ('post-images','post-videos') or exists(select 1 from public.babo_identity_cases c where c.user_id=(select auth.uid()) and c.environment='production' and c.decision_scope='identity' and c.access_status='verified'));
create policy babo_creator_identity_for_media_updates on storage.objects as restrictive for update to authenticated using (bucket_id not in ('post-images','post-videos') or exists(select 1 from public.babo_identity_cases c where c.user_id=(select auth.uid()) and c.environment='production' and c.decision_scope='identity' and c.access_status='verified')) with check (bucket_id not in ('post-images','post-videos') or exists(select 1 from public.babo_identity_cases c where c.user_id=(select auth.uid()) and c.environment='production' and c.decision_scope='identity' and c.access_status='verified'));
commit;