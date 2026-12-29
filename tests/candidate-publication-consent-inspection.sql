-- Disposable database only, no real media or provider credentials.
begin;
create function pg_temp.register_fixture(v text default 'v1',n bigint default 12,h text default repeat('a',64),s text default 'public_preview')
returns jsonb language sql security invoker set search_path='' as $$
 select babo_internal.register_publication_inspection(
 '50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000001',
 v,'post-images','10000000-0000-4000-8000-000000000003/fixture.png',s,'image/png',n,h)
$$;
do $$declare role_ text;begin
 foreach role_ in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(role_,'babo_internal.register_publication_inspection(uuid,uuid,uuid,text,text,text,text,text,bigint,text)','execute')
  or has_table_privilege(role_,'babo_internal.publication_inspection_proofs','INSERT')
  or has_table_privilege(role_,'babo_internal.publication_inspection_proofs','SELECT')
  or has_table_privilege(role_,'babo_internal.publication_inspection_release','UPDATE') then raise exception 'Unexpected proof permission';end if;
 end loop;
 begin perform pg_temp.register_fixture(); raise exception 'Disabled registration accepted'; exception when insufficient_privilege then null;end;
end$$;
select 'PASS inspection default closed, no roles granted' result;
update babo_internal.publication_inspection_release set enabled=true;
do $$declare r jsonb;r2 jsonb;begin
 begin perform pg_temp.register_fixture('v2');raise exception 'Wrong version accepted';exception when insufficient_privilege then null;end;
 begin perform pg_temp.register_fixture('v1',13);raise exception 'Wrong size accepted';exception when insufficient_privilege then null;end;
 begin perform pg_temp.register_fixture('v1',12,repeat('a',64),'gift_locked');raise exception 'Wrong scope accepted';exception when insufficient_privilege then null;end;
 update storage.buckets set public=true where id='post-images';
 begin perform pg_temp.register_fixture();raise exception 'Public bucket accepted';exception when insufficient_privilege then null;end;
 update storage.buckets set public=false where id='post-images';
 update storage.objects set metadata='{"mimetype":"image/jpeg","size":12}' where id='60000000-0000-4000-8000-000000000001';
 begin perform pg_temp.register_fixture();raise exception 'Wrong MIME accepted';exception when insufficient_privilege then null;end;
 update storage.objects set metadata='{"mimetype":"image/png","size":12}',owner_id='wrong' where id='60000000-0000-4000-8000-000000000001';
 begin perform pg_temp.register_fixture();raise exception 'Wrong owner accepted';exception when insufficient_privilege then null;end;
 update storage.objects set owner_id='10000000-0000-4000-8000-000000000003' where id='60000000-0000-4000-8000-000000000001';
 update public.creator_posts set status='removed' where id='50000000-0000-4000-8000-000000000001';
 begin perform pg_temp.register_fixture();raise exception 'Removed post accepted';exception when insufficient_privilege then null;end;
 update public.creator_posts set status='private' where id='50000000-0000-4000-8000-000000000001';
 r:=pg_temp.register_fixture();r2:=pg_temp.register_fixture();
 if r is distinct from r2 or r->>'contentSha256'<>repeat('a',64) or r->>'proofId' is null
 or (select count(*) from babo_internal.publication_inspection_proofs)<>1
 or (select count(*) from babo_internal.publication_consent_assets)<>0 then raise exception 'Proof invalid or creates consent';end if;
 begin perform pg_temp.register_fixture('v1',12,repeat('b',64));raise exception 'Conflicting hash accepted';exception when insufficient_privilege then null;end;
 begin update babo_internal.publication_inspection_proofs set content_sha256=repeat('b',64);raise exception 'Proof mutated';exception when object_not_in_prerequisite_state then null;end;
 begin insert into babo_internal.publication_consent_assets(post_id,creator_id,storage_object_id,storage_version,content_sha256,scope,participant_count)
 values('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000001','v1',repeat('b',64),'public_preview',1);
 raise exception 'Uninspected asset allowed';exception when foreign_key_violation then null;end;
 if not babo_internal.publication_inspection_current('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000001','v1','public_preview',repeat('a',64)) then raise exception 'Registered proof missing';end if;
 update storage.objects set metadata='{"mimetype":"image/png","size":13}' where id='60000000-0000-4000-8000-000000000001';
 if babo_internal.publication_inspection_current('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000001','v1','public_preview',repeat('a',64)) then raise exception 'Stale proof accepted';end if;
end$$;
select 'PASS canonical checks, idempotency, immutability, exact proof FK and changed metadata' result;
rollback;
