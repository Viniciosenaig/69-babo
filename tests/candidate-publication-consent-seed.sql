-- Fictional assets in a disposable database only (no bytes, identities or money).
-- Synthetic hashes stand in for version-pinned streams; not real content.
update babo_internal.publication_inspection_release set enabled=true;
select babo_internal.register_publication_inspection('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000001','v1','post-images','10000000-0000-4000-8000-000000000003/fixture.png','public_preview','image/png',12,repeat('a',64));
select babo_internal.register_publication_inspection('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000002','v1','post-videos','10000000-0000-4000-8000-000000000003/fixture.mp4','gift_locked','video/mp4',24,repeat('b',64));
update babo_internal.publication_inspection_release set enabled=false;
insert into babo_internal.publication_consent_assets(id,post_id,creator_id,storage_object_id,storage_version,content_sha256,scope,participant_count) values
('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000001','v1',repeat('a',64),'public_preview',2),
('70000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000002','v1',repeat('b',64),'gift_locked',2);
insert into babo_internal.publication_participant_manifest(asset_id,participant_id,identity_case_id) values
('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','40000000-0000-4000-8000-000000000001'),
('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002'),
('70000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','40000000-0000-4000-8000-000000000001'),
('70000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004','40000000-0000-4000-8000-000000000003');
update babo_internal.publication_consent_assets set manifest_reviewed_at=clock_timestamp(),moderation_approved_at=clock_timestamp();
update babo_internal.publication_participant_manifest set preview_confirmed_at=clock_timestamp();
