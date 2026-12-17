-- 69 BABO: registro inicial de publicações privadas
-- Execute no Supabase > SQL Editor > New query > Run.
-- Tabela separada para não alterar nem apagar a tabela posts existente.

create table if not exists public.creator_posts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  media_bucket text not null check (media_bucket in ('post-images','post-videos')),
  media_path text not null,
  media_type text not null check (media_type in ('image','video')),
  price_coins integer not null default 0 check (price_coins >= 0 and price_coins <= 1000000),
  status text not null default 'private' check (status in ('private','pending_review','published','removed')),
  created_at timestamptz not null default now(),
  constraint creator_posts_bucket_type check (
    (media_bucket = 'post-images' and media_type = 'image') or
    (media_bucket = 'post-videos' and media_type = 'video')
  ),
  constraint creator_posts_owner_path check (split_part(media_path, '/', 1) = creator_id::text)
);

alter table public.creator_posts enable row level security;
revoke all privileges on table public.creator_posts from anon;
revoke insert, update, truncate, trigger, references on public.creator_posts from authenticated;
grant select, delete on public.creator_posts to authenticated;
grant insert (creator_id, title, description, media_bucket, media_path, media_type, price_coins, status) on public.creator_posts to authenticated;
grant update (title, description, price_coins) on public.creator_posts to authenticated;

drop policy if exists "Creators can view own posts" on public.creator_posts;
create policy "Creators can view own posts" on public.creator_posts
for select to authenticated using (auth.uid() = creator_id);

drop policy if exists "Creators can insert own posts" on public.creator_posts;
create policy "Creators can insert own posts" on public.creator_posts
for insert to authenticated with check (auth.uid() = creator_id and status = 'private');

drop policy if exists "Creators can update own posts" on public.creator_posts;
create policy "Creators can update own posts" on public.creator_posts
for update to authenticated using (auth.uid() = creator_id) with check (auth.uid() = creator_id);

drop policy if exists "Creators can delete own posts" on public.creator_posts;
create policy "Creators can delete own posts" on public.creator_posts
for delete to authenticated using (auth.uid() = creator_id);
