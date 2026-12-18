begin;
create table public.babo_safety_acknowledgements (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 version text not null check (version = 'beta-safety-2026-12-18'),
 adult_declared boolean not null check (adult_declared),
 content_rules_accepted boolean not null check (content_rules_accepted),
 recorded_at timestamptz not null default now(),
 primary key(user_id, version)
);
alter table public.babo_safety_acknowledgements enable row level security;
revoke all on public.babo_safety_acknowledgements from public, anon, authenticated;
grant select on public.babo_safety_acknowledgements to authenticated;
grant insert(version,adult_declared,content_rules_accepted) on public.babo_safety_acknowledgements to authenticated;
create policy safety_ack_read_own on public.babo_safety_acknowledgements for select to authenticated using ((select auth.uid())=user_id);
create policy safety_ack_insert_own on public.babo_safety_acknowledgements for insert to authenticated with check ((select auth.uid())=user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
commit;