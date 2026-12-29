-- CANDIDATE ONLY. Non-explicit content; no upload, publication, monetization,
-- signed URL, provider verification or storage processing is enabled here.
-- Requires the independent identity and current-session candidate migrations.
begin;
create table babo_internal.publication_consent_release (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into babo_internal.publication_consent_release(singleton,enabled) values(true,false);
-- Registration is an independent, default-closed trusted-database operation.
-- A storage version/header is not proof of identity, content moderation or consent.
create table babo_internal.publication_inspection_release (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into babo_internal.publication_inspection_release(singleton,enabled) values(true,false);
create table babo_internal.publication_inspection_proofs (
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.creator_posts(id) on delete cascade,
 creator_id uuid not null references auth.users(id) on delete cascade,
 storage_object_id uuid not null,
 storage_version text not null check(length(storage_version) between 1 and 200),
 bucket text not null check(bucket in ('post-images','post-videos')),
 object_name text not null check(length(object_name) between 1 and 1024),
 scope text not null check(scope in ('private','public_preview','gift_locked')),
 mime text not null,
 byte_length bigint not null check(byte_length>0),
 content_sha256 text not null check(content_sha256 ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default clock_timestamp(),
 unique(post_id,storage_object_id,storage_version,scope),
 unique(post_id,creator_id,storage_object_id,storage_version,scope,content_sha256)
);
-- Only the trusted server worker may call this through an owner-controlled
-- database connection. No API route, no client or generic service-role grant.
-- Its caller MUST hash the real immutable version-pinned bytes first.
create function babo_internal.register_publication_inspection(
 p_post uuid,p_creator uuid,p_object uuid,p_version text,p_bucket text,p_name text,
 p_scope text,p_mime text,p_length bigint,p_sha256 text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare enabled_ boolean; pr public.creator_posts%rowtype; obj storage.objects%rowtype;
 bk storage.buckets%rowtype; proof babo_internal.publication_inspection_proofs%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed'
 or p_post is null or p_creator is null or p_object is null
 or p_version is null or length(p_version) not between 1 and 200 or p_version !~ '^[ -~]+$'
 or p_bucket is null or p_name is null or length(p_name) not between 1 and 1024
 or left(p_name,length(p_creator::text)+1)<>p_creator::text||'/'
 or p_name !~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$'
 or p_name ~ '(^|/)\.{1,2}(/|$)'
 or p_scope is null or p_scope not in ('private','public_preview','gift_locked')
 or p_mime is null or p_length is null or p_length<1
 or not ((p_bucket='post-images' and p_mime in ('image/jpeg','image/png','image/webp') and p_length<=15728640)
      or (p_bucket='post-videos' and p_mime in ('video/mp4','video/webm') and p_length<=52428800))
 or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
 then raise exception 'Inspection unavailable' using errcode='42501';end if;
 select enabled into enabled_ from babo_internal.publication_inspection_release where singleton for share;
 if enabled_ is distinct from true then raise exception 'Inspection unavailable' using errcode='42501';end if;
 -- Lock the canonical post, object and bucket, then compare all inspected
 -- fields in the same transaction as the immutable proof insert.
 select * into pr from public.creator_posts where id=p_post for share;
 if not found or pr.creator_id is distinct from p_creator or pr.media_bucket is distinct from p_bucket
 or pr.media_path is distinct from p_name or pr.requested_visibility is distinct from p_scope
 or pr.status is distinct from 'private' then raise exception 'Inspection unavailable' using errcode='42501';end if;
 select * into obj from storage.objects where id=p_object for share;
 if not found or obj.bucket_id is distinct from p_bucket or obj.name is distinct from p_name
 or obj.version is distinct from p_version or obj.owner_id is distinct from p_creator::text
 or obj.archived_at is not null or obj.is_delete_marker is distinct from false
 or obj.metadata->>'mimetype' is distinct from p_mime
 or obj.metadata->>'size' is distinct from p_length::text then raise exception 'Inspection unavailable' using errcode='42501';end if;
 select * into bk from storage.buckets where id=p_bucket for share;
 if not found or bk.public is distinct from false then raise exception 'Inspection unavailable' using errcode='42501';end if;
 insert into babo_internal.publication_inspection_proofs(post_id,creator_id,storage_object_id,storage_version,bucket,object_name,scope,mime,byte_length,content_sha256)
 values(p_post,p_creator,p_object,p_version,p_bucket,p_name,p_scope,p_mime,p_length,p_sha256)
 on conflict(post_id,storage_object_id,storage_version,scope) do nothing;
 select * into proof from babo_internal.publication_inspection_proofs
 where post_id=p_post and storage_object_id=p_object and storage_version=p_version and scope=p_scope for share;
 if not found or (proof.creator_id,proof.bucket,proof.object_name,proof.mime,proof.byte_length,proof.content_sha256)
 is distinct from (p_creator,p_bucket,p_name,p_mime,p_length,p_sha256) then
 raise exception 'Inspection unavailable' using errcode='42501';end if;
 return jsonb_build_object('proofId',proof.id,'postId',proof.post_id,'creatorId',proof.creator_id,
 'storageObjectId',proof.storage_object_id,'version',proof.storage_version,'bucket',proof.bucket,
 'name',proof.object_name,'scope',proof.scope,'mime',proof.mime,'byteLength',proof.byte_length,'contentSha256',proof.content_sha256);
end$$;
revoke all on function babo_internal.register_publication_inspection(uuid,uuid,uuid,text,text,text,text,text,bigint,text) from public,anon,authenticated,service_role;
create function babo_internal.publication_inspection_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Immutable publication inspection' using errcode='55000';end$$;
revoke all on function babo_internal.publication_inspection_immutable() from public,anon,authenticated,service_role;
create trigger publication_inspection_immutable before update on babo_internal.publication_inspection_proofs
 for each row execute function babo_internal.publication_inspection_immutable();

-- Recheck the current canonical pointer after registration. An immutable proof
-- is not authority for a changed path, bucket, version, owner, size or MIME.
create function babo_internal.publication_inspection_current(
 p_post uuid,p_creator uuid,p_object uuid,p_version text,p_scope text,p_sha256 text
) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from babo_internal.publication_inspection_proofs i
  join public.creator_posts p on p.id=i.post_id and p.creator_id=i.creator_id
  join storage.objects o on o.id=i.storage_object_id and o.version=i.storage_version
     and o.bucket_id=i.bucket and o.name=i.object_name
  join storage.buckets b on b.id=i.bucket
  where i.post_id=p_post and i.creator_id=p_creator and i.storage_object_id=p_object
    and i.storage_version=p_version and i.scope=p_scope and i.content_sha256=p_sha256
    and p.media_bucket=i.bucket and p.media_path=i.object_name and p.requested_visibility=i.scope and p.status<>'removed'
    and o.owner_id=i.creator_id::text and o.archived_at is null and not o.is_delete_marker and b.public=false
    and o.metadata->>'mimetype'=i.mime and o.metadata->>'size'=i.byte_length::text)
$$;
revoke all on function babo_internal.publication_inspection_current(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;

create table babo_internal.publication_consent_assets (
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.creator_posts(id) on delete cascade,
 creator_id uuid not null references auth.users(id) on delete cascade,
 storage_object_id uuid not null,
 storage_version text not null check(length(storage_version) between 1 and 200),
 content_sha256 text not null check(content_sha256 ~ '^[0-9a-f]{64}$'),
 scope text not null check(scope in ('private','public_preview','gift_locked')),
 participant_count integer not null check(participant_count>0),
 created_at timestamptz not null default clock_timestamp(),
 manifest_reviewed_at timestamptz,
 moderation_approved_at timestamptz,
 revoked_at timestamptz,
 unique(id,content_sha256,scope),
 foreign key(post_id,creator_id,storage_object_id,storage_version,scope,content_sha256)
  references babo_internal.publication_inspection_proofs(post_id,creator_id,storage_object_id,storage_version,scope,content_sha256) on delete cascade,
 unique(post_id,storage_object_id,storage_version,scope),
 check(manifest_reviewed_at is null or manifest_reviewed_at>=created_at),
 check(moderation_approved_at is null or moderation_approved_at>=created_at),
 check(revoked_at is null or revoked_at>=created_at)
);
create index publication_consent_assets_creator_idx on babo_internal.publication_consent_assets(creator_id);
create table babo_internal.publication_participant_manifest (
 asset_id uuid not null references babo_internal.publication_consent_assets(id) on delete cascade,
 participant_id uuid not null references auth.users(id) on delete cascade,
 identity_case_id uuid not null references public.babo_identity_cases(id) on delete cascade,
 -- Trusted preview proof only: a future protected viewer must bind exact
 -- moderated bytes and the stated audience to the participant's session.
 -- Never accept a client-supplied timestamp, hash assertion or identity flag.
 preview_confirmed_at timestamptz,
 primary key(asset_id,participant_id),
 unique(asset_id,participant_id,identity_case_id)
);
create index publication_manifest_participant_idx on babo_internal.publication_participant_manifest(participant_id);
create index publication_manifest_case_idx on babo_internal.publication_participant_manifest(identity_case_id);
create table babo_internal.publication_participant_consents (
 asset_id uuid not null,
 participant_id uuid not null,
 identity_case_id uuid not null,
 content_sha256 text not null,
 scope text not null,
 consented_at timestamptz,
 revoked_at timestamptz,
 primary key(asset_id,participant_id),
 foreign key(asset_id,participant_id,identity_case_id) references babo_internal.publication_participant_manifest(asset_id,participant_id,identity_case_id) on delete cascade,
 foreign key(asset_id,content_sha256,scope) references babo_internal.publication_consent_assets(id,content_sha256,scope) on delete cascade,
 check(consented_at is not null or revoked_at is not null),
 check(consented_at is null or revoked_at is null or revoked_at>=consented_at)
);
-- No client/service-role ever reads the private tables or writes the manifest.
do $$declare t text;begin
 foreach t in array array['publication_inspection_release','publication_inspection_proofs','publication_consent_release','publication_consent_assets','publication_participant_manifest','publication_participant_consents'] loop
  execute format('alter table babo_internal.%I enable row level security',t);
  execute format('alter table babo_internal.%I force row level security',t);
  execute format('revoke all on babo_internal.%I from public,anon,authenticated,service_role',t);
 end loop;
end$$;

-- Preserve immutable asset identity. Trusted review may fill timestamp fields
-- once; revocation is terminal. A new asset version requires a new manifest.
create function babo_internal.publication_asset_immutable() returns trigger language plpgsql set search_path='' as $$begin
 if (new.id,new.post_id,new.creator_id,new.storage_object_id,new.storage_version,new.content_sha256,new.scope,new.participant_count,new.created_at)
 is distinct from (old.id,old.post_id,old.creator_id,old.storage_object_id,old.storage_version,old.content_sha256,old.scope,old.participant_count,old.created_at)
 or (old.manifest_reviewed_at is not null and new.manifest_reviewed_at is distinct from old.manifest_reviewed_at)
 or (old.moderation_approved_at is not null and new.moderation_approved_at is distinct from old.moderation_approved_at)
 or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
 then raise exception 'Immutable publication asset' using errcode='55000';end if;
 return new;
end$$;
revoke all on function babo_internal.publication_asset_immutable() from public,anon,authenticated,service_role;
create trigger publication_asset_immutable before update on babo_internal.publication_consent_assets for each row execute function babo_internal.publication_asset_immutable();
create function babo_internal.publication_manifest_guard() returns trigger language plpgsql set search_path='' as $$
declare a babo_internal.publication_consent_assets%rowtype;
begin
 select * into a from babo_internal.publication_consent_assets where id=new.asset_id for update;
 if not found or a.revoked_at is not null then raise exception 'Manifest unavailable' using errcode='55000';end if;
 if tg_op='INSERT' then
  if a.manifest_reviewed_at is not null or new.preview_confirmed_at is not null then raise exception 'Manifest already sealed' using errcode='55000';end if;
 else
  if (new.asset_id,new.participant_id,new.identity_case_id) is distinct from (old.asset_id,old.participant_id,old.identity_case_id)
    or old.preview_confirmed_at is not null or new.preview_confirmed_at is null
    or a.manifest_reviewed_at is null or a.moderation_approved_at is null
    or new.preview_confirmed_at<greatest(a.manifest_reviewed_at,a.moderation_approved_at)
    or new.preview_confirmed_at>clock_timestamp() then raise exception 'Manifest or preview cannot be changed' using errcode='55000';end if;
 end if;
 return new;
end$$;
revoke all on function babo_internal.publication_manifest_guard() from public,anon,authenticated,service_role;
create trigger publication_manifest_guard before insert or update on babo_internal.publication_participant_manifest for each row execute function babo_internal.publication_manifest_guard();

-- Current independent identity and existing manual penalty/appeal semantics.
create function babo_internal.publication_identity_ok(p_user uuid,p_case uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from auth.users u join public.babo_identity_cases i on i.user_id=u.id
   where u.id=p_user and i.id=p_case and u.email_confirmed_at is not null and not u.is_anonymous
   and i.environment='production' and i.decision_scope='identity' and i.access_status='verified')
 and not exists(select 1 from public.babo_penalties p where p.target_id=p_user
    and (p.kind='ban' or (p.kind='suspension' and p.expires_at>clock_timestamp()))
    and not exists(select 1 from public.babo_appeals a where a.penalty_id=p.id and a.status='accepted'))
$$;
revoke all on function babo_internal.publication_identity_ok(uuid,uuid) from public,anon,authenticated,service_role;

-- Only the participant themself may accept/withdraw. There is no creator or
-- staff override. New consent is disabled by default; withdrawal remains
-- possible for an existing registered asset even if commercial gates close.
create function babo_internal.publication_consent_decide(p_asset uuid,p_content_sha text,p_scope text,p_decision text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a babo_internal.publication_consent_assets%rowtype; m babo_internal.publication_participant_manifest%rowtype;
 actor uuid:=auth.uid(); expiry timestamptz; at_ timestamptz; enabled_ boolean; c babo_internal.publication_participant_consents%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed' or not babo_internal.identity_member_session_ok()
   or p_asset is null or p_content_sha is null or p_scope is null or p_decision is null or p_decision not in ('accept','withdraw') then
  raise exception 'Consentimento indisponível' using errcode='42501';end if;
 select enabled into enabled_ from babo_internal.publication_consent_release where singleton for share;
 select * into a from babo_internal.publication_consent_assets where id=p_asset for update;
 if not found or a.content_sha256 is distinct from p_content_sha or a.scope is distinct from p_scope then raise exception 'Consentimento indisponível' using errcode='42501';end if;
 select * into m from babo_internal.publication_participant_manifest where asset_id=a.id and participant_id=actor for share;
 if not found then raise exception 'Consentimento indisponível' using errcode='42501';end if;
 -- Final session check after contention on the immutable asset/manifest.
 select s.not_after into expiry from auth.sessions s join auth.users u on u.id=s.user_id
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' and u.email_confirmed_at is not null and not u.is_anonymous for share of s,u;
 at_:=clock_timestamp();
 if not found or (expiry is not null and expiry<=at_) or not babo_internal.identity_member_session_ok() then raise exception 'Consentimento indisponível' using errcode='42501';end if;
 select * into c from babo_internal.publication_participant_consents where asset_id=a.id and participant_id=actor for update;
 if p_decision='withdraw' then
  insert into babo_internal.publication_participant_consents(asset_id,participant_id,identity_case_id,content_sha256,scope,revoked_at)
    values(a.id,actor,m.identity_case_id,a.content_sha256,a.scope,at_)
    on conflict(asset_id,participant_id) do update set revoked_at=coalesce(babo_internal.publication_participant_consents.revoked_at,excluded.revoked_at);
  return jsonb_build_object('state','withdrawn');
 end if;
 if enabled_ is distinct from true or a.revoked_at is not null or a.manifest_reviewed_at is null or a.moderation_approved_at is null
    or not babo_internal.publication_inspection_current(a.post_id,a.creator_id,a.storage_object_id,a.storage_version,a.scope,a.content_sha256)
    or m.preview_confirmed_at is null or m.preview_confirmed_at<greatest(a.manifest_reviewed_at,a.moderation_approved_at)
    or m.preview_confirmed_at>at_ or c.revoked_at is not null
    or (select count(*) from babo_internal.publication_participant_manifest where asset_id=a.id)<>a.participant_count
    or not exists(select 1 from babo_internal.publication_participant_manifest where asset_id=a.id and participant_id=a.creator_id)
    or not exists(select 1 from public.creator_posts p
      join storage.objects o on o.id=a.storage_object_id and o.version=a.storage_version and o.bucket_id=p.media_bucket and o.name=p.media_path
      join storage.buckets b on b.id=o.bucket_id
      where p.id=a.post_id and p.creator_id=a.creator_id and p.requested_visibility=a.scope and p.status<>'removed'
        and b.public=false and o.bucket_id in ('post-images','post-videos') and o.owner_id=a.creator_id::text
        and o.archived_at is null and not o.is_delete_marker)
    then raise exception 'Consentimento indisponível' using errcode='42501';end if;
 -- Lock actual identity evidence. Do not turn age-only or self-declaration into identity proof.
 perform 1 from public.babo_identity_cases where id=m.identity_case_id and user_id=actor for share;
 if not found or not babo_internal.publication_identity_ok(actor,m.identity_case_id)
 or (expiry is not null and expiry<=clock_timestamp()) then raise exception 'Consentimento indisponível' using errcode='42501';end if;
 insert into babo_internal.publication_participant_consents(asset_id,participant_id,identity_case_id,content_sha256,scope,consented_at)
 values(a.id,actor,m.identity_case_id,a.content_sha256,a.scope,clock_timestamp()) on conflict(asset_id,participant_id) do nothing;
 if expiry is not null and expiry<=clock_timestamp() then raise exception 'Consentimento indisponível' using errcode='42501';end if;
 return jsonb_build_object('state','accepted');
end$$;
revoke all on function babo_internal.publication_consent_decide(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function babo_internal.publication_consent_decide(uuid,text,text,text) to authenticated;
create function public.babo_candidate_publication_consent(p_asset uuid,p_content_sha text,p_scope text,p_decision text)
returns jsonb language sql security invoker set search_path='' as $$select babo_internal.publication_consent_decide(p_asset,p_content_sha,p_scope,p_decision)$$;
revoke all on function public.babo_candidate_publication_consent(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.babo_candidate_publication_consent(uuid,text,text,text) to authenticated;

-- Private eligibility is NOT a media access or publication authorization.
-- Ingestion must independently compute SHA-256 over actual immutable bytes;
-- a storage version/metadata record alone cannot prove the bytes were reviewed.
create function babo_internal.publication_consent_eligible(p_asset uuid,p_post uuid,p_scope text)
returns boolean language sql stable set search_path='' as $$
 select coalesce((select enabled from babo_internal.publication_consent_release where singleton),false)
 and exists(select 1 from babo_internal.publication_consent_assets a
  join public.creator_posts p on p.id=a.post_id and p.creator_id=a.creator_id
  join storage.objects o on o.id=a.storage_object_id and o.version=a.storage_version and o.bucket_id=p.media_bucket and o.name=p.media_path
  join storage.buckets b on b.id=o.bucket_id
  where a.id=p_asset and p.id=p_post and a.scope=p_scope and p.requested_visibility=a.scope and p.status<>'removed'
    and b.public=false and o.bucket_id in ('post-images','post-videos') and o.owner_id=a.creator_id::text
    and o.archived_at is null and not o.is_delete_marker
    and babo_internal.publication_inspection_current(a.post_id,a.creator_id,a.storage_object_id,a.storage_version,a.scope,a.content_sha256)
    and a.manifest_reviewed_at is not null and a.manifest_reviewed_at<=clock_timestamp()
    and a.moderation_approved_at is not null and a.moderation_approved_at<=clock_timestamp() and a.revoked_at is null
    and exists(select 1 from babo_internal.publication_participant_manifest m where m.asset_id=a.id and m.participant_id=a.creator_id)
    and (select count(*) from babo_internal.publication_participant_manifest m where m.asset_id=a.id)=a.participant_count
    and not exists(select 1 from babo_internal.publication_participant_manifest m
      left join babo_internal.publication_participant_consents c on c.asset_id=m.asset_id and c.participant_id=m.participant_id
      where m.asset_id=a.id and (m.preview_confirmed_at is null or m.preview_confirmed_at<greatest(a.manifest_reviewed_at,a.moderation_approved_at)
        or c.consented_at is null or c.consented_at<m.preview_confirmed_at or c.consented_at>clock_timestamp() or c.revoked_at is not null
        or c.content_sha256 is distinct from a.content_sha256 or c.scope is distinct from a.scope
        or c.identity_case_id is distinct from m.identity_case_id or not babo_internal.publication_identity_ok(m.participant_id,m.identity_case_id)))
 )
$$;
revoke all on function babo_internal.publication_consent_eligible(uuid,uuid,text) from public,anon,authenticated,service_role;
-- Existing creator/public upload release policies must still be restrictive.
do $$begin
 if (select enabled from babo_internal.publication_inspection_release where singleton) is distinct from false
 or (select enabled from babo_internal.publication_consent_release where singleton) is distinct from false
 or has_function_privilege('anon','public.babo_candidate_publication_consent(uuid,text,text,text)','execute')
 or (select count(*) from pg_policies where schemaname='public' and tablename in ('posts','creator_posts') and policyname in ('babo_creator_posts_release_hold_insert','babo_creator_posts_release_hold_update','babo_legacy_posts_release_hold_insert','babo_legacy_posts_release_hold_update') and permissive='RESTRICTIVE' and with_check='false')<>4
 or (select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('babo_creator_media_release_hold_insert','babo_creator_media_release_hold_update') and permissive='RESTRICTIVE')<>2 then raise exception 'Unsafe publication release';end if;
end$$;
commit;
