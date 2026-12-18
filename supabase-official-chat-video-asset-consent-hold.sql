-- Private registry for immutable video versions and participant consent.
-- Storage schema remains read-only; no upload, download, payment or public access.
create table babo_internal.official_chat_video_assets (
 id uuid primary key default gen_random_uuid(),
 creator_id uuid not null references auth.users(id) on delete cascade,
 storage_object_id uuid not null,
 storage_version text not null check (length(storage_version) between 1 and 200),
 sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
 manifest_participant_count integer not null check (manifest_participant_count > 0),
 manifest_reviewed_at timestamptz,
 moderation_approved_at timestamptz,
 revoked_at timestamptz,
 created_at timestamptz not null default now(),
 unique (id, creator_id),
 unique (id, sha256),
 unique (storage_object_id, storage_version),
 check (manifest_reviewed_at is null or manifest_reviewed_at >= created_at),
 check (moderation_approved_at is null or moderation_approved_at >= created_at),
 check (revoked_at is null or revoked_at >= created_at)
);
create index official_chat_video_assets_creator_idx on babo_internal.official_chat_video_assets(creator_id);
create table babo_internal.official_chat_video_consents (
 video_id uuid not null,
 sha256 text not null,
 participant_id uuid not null references auth.users(id) on delete cascade,
 identity_case_id uuid not null references public.babo_identity_cases(id) on delete cascade,
 scope text not null check (scope='private_paid_chat'),
 consented_at timestamptz not null,
 revoked_at timestamptz,
 primary key(video_id, participant_id),
 foreign key(video_id,sha256) references babo_internal.official_chat_video_assets(id,sha256) on delete cascade,
 check(revoked_at is null or revoked_at >= consented_at)
);
create index official_chat_video_consents_participant_idx on babo_internal.official_chat_video_consents(participant_id);
create index official_chat_video_consents_case_idx on babo_internal.official_chat_video_consents(identity_case_id);

alter table babo_internal.official_chat_video_assets enable row level security;
alter table babo_internal.official_chat_video_assets force row level security;
alter table babo_internal.official_chat_video_consents enable row level security;
alter table babo_internal.official_chat_video_consents force row level security;
revoke all on babo_internal.official_chat_video_assets,babo_internal.official_chat_video_consents from public,anon,authenticated,service_role;
create trigger official_video_assets_write_hold before insert or update on babo_internal.official_chat_video_assets
 for each row execute function babo_internal.official_chat_video_ledger_write_hold();
create trigger official_video_consents_write_hold before insert or update on babo_internal.official_chat_video_consents
 for each row execute function babo_internal.official_chat_video_ledger_write_hold();

-- Tie a quote to the registry's exact video and creator. Never reference a user-provided URL.
alter table babo_internal.official_chat_video_offers
 add constraint official_video_offer_registered_creator foreign key(video_id,seller_id)
 references babo_internal.official_chat_video_assets(id,creator_id) on delete cascade;
create index official_chat_video_offers_asset_idx on babo_internal.official_chat_video_offers(video_id,seller_id);

-- Read-only private prerequisite, NOT a purchase authorization or signed URL issuer.
-- Manifest review is an independent future process that must identify ALL persons.
-- Server ingestion must compute SHA-256 and independently validate the immutable bytes.
create function babo_internal.official_chat_video_asset_eligible(p_video uuid,p_creator uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists (
  select 1 from babo_internal.official_chat_video_assets a
  join storage.objects o on o.id=a.storage_object_id and o.version=a.storage_version
  join storage.buckets b on b.id=o.bucket_id
  join public.babo_identity_cases creator on creator.user_id=a.creator_id
  where a.id=p_video and a.creator_id=p_creator
   and o.bucket_id='chat-videos' and b.public=false and o.owner_id=a.creator_id::text
   and o.archived_at is null and not coalesce(o.is_delete_marker,false)
   and a.manifest_reviewed_at is not null and a.manifest_reviewed_at<=now()
   and a.moderation_approved_at is not null and a.moderation_approved_at<=now()
   and a.revoked_at is null
   and creator.environment='production' and creator.access_status='verified'
   and babo_internal.official_chat_eligible(a.creator_id)
   and exists(select 1 from babo_internal.official_chat_video_consents c where c.video_id=a.id and c.participant_id=a.creator_id)
   and (select count(*) from babo_internal.official_chat_video_consents c where c.video_id=a.id)=a.manifest_participant_count
   and not exists (
    select 1 from babo_internal.official_chat_video_consents c
    left join public.babo_identity_cases i on i.id=c.identity_case_id and i.user_id=c.participant_id
    where c.video_id=a.id and (
     c.sha256<>a.sha256 or c.revoked_at is not null or c.consented_at<a.created_at or c.consented_at>now()
     or i.id is null or i.environment is distinct from 'production' or i.access_status is distinct from 'verified'
     or not babo_internal.official_chat_eligible(c.participant_id)
    )
   )
 )
$$;
revoke all on function babo_internal.official_chat_video_asset_eligible(uuid,uuid) from public,anon,authenticated,service_role;
-- The purchase authorization remains unconditionally false, and all existing holds remain.
