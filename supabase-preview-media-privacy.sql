begin;
-- Until moderation and entitlement checks exist, never allow a creator to self-publish.
create policy babo_preview_private_updates on public.creator_posts as restrictive
for update to authenticated
using (creator_id=(select auth.uid()) and status='private')
with check (creator_id=(select auth.uid()) and status='private');

-- Legacy media records have no entitlement check; retain them for owner/admin only.
create policy babo_legacy_posts_preview_read on public.posts as restrictive
for select to authenticated
using (creator_id=(select auth.uid()) or (select public.is_admin()));
commit;