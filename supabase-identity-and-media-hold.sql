begin;
create table public.babo_identity_requests (
 user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 request_version text not null check(request_version='beta-identity-2026-12-18'),
 requested_at timestamptz not null default now()
);
alter table public.babo_identity_requests enable row level security;
revoke all on public.babo_identity_requests from public,anon,authenticated;
grant select,delete on public.babo_identity_requests to authenticated;
grant insert(request_version) on public.babo_identity_requests to authenticated;
create policy identity_request_own_read on public.babo_identity_requests for select to authenticated using ((select auth.uid())=user_id);
create policy identity_request_own_cancel on public.babo_identity_requests for delete to authenticated using ((select auth.uid())=user_id);
create policy identity_request_own_submit on public.babo_identity_requests for insert to authenticated with check (
 (select auth.uid())=user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false'
 and exists (select 1 from public.babo_safety_acknowledgements a where a.user_id=(select auth.uid()) and a.version='beta-safety-2026-12-18' and a.adult_declared and a.content_rules_accepted)
);
-- Freeze direct client uploads of creator media during the verification hold.
create policy babo_creator_media_release_hold_insert on storage.objects as restrictive for insert to anon,authenticated with check (bucket_id not in ('post-images','post-videos'));
create policy babo_creator_media_release_hold_update on storage.objects as restrictive for update to anon,authenticated using (bucket_id not in ('post-images','post-videos')) with check (bucket_id not in ('post-images','post-videos'));
create policy babo_legacy_posts_release_hold_insert on public.posts as restrictive for insert to anon,authenticated with check (false);
create policy babo_legacy_posts_release_hold_update on public.posts as restrictive for update to anon,authenticated using (false) with check (false);
-- Keep preview metadata frozen, even if a future migration accidentally grants write privileges.
create policy babo_creator_posts_release_hold_insert on public.creator_posts as restrictive for insert to anon,authenticated with check (false);
create policy babo_creator_posts_release_hold_update on public.creator_posts as restrictive for update to anon,authenticated using (false) with check (false);
commit;