-- Disposable DB only; all fictional registry rows and gate changes rolled back.
begin;
\ir candidate-publication-consent-seed.sql
do $$declare r text;t text;p text;begin
 if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Closed gate grants eligibility';end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach t in array array['publication_inspection_release','publication_inspection_proofs','publication_consent_release','publication_consent_assets','publication_participant_manifest','publication_participant_consents'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER'] loop
    if has_table_privilege(r,'babo_internal.'||t,p) then raise exception 'Unexpected registry grant % % %',r,t,p;end if;
   end loop;
  end loop;
  if has_function_privilege(r,'babo_internal.publication_consent_eligible(uuid,uuid,text)','execute') then raise exception 'Eligibility exposed';end if;
 end loop;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='babo_internal' and c.relname in ('publication_inspection_release','publication_inspection_proofs','publication_consent_release','publication_consent_assets','publication_participant_manifest','publication_participant_consents') and c.relrowsecurity and c.relforcerowsecurity)<>6 then raise exception 'Private RLS not forced';end if;
end$$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000003"}',true);
do $$begin
 begin perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','accept');raise exception 'Closed gate accepts';exception when insufficient_privilege then null;end;
end$$;
reset role;
select 'PASS closed gate, no public registry access, forced RLS' result;
-- Enable only in the disposable transaction to exercise every candidate rule.
update babo_internal.publication_consent_release set enabled=true;
set local role authenticated;
do $$begin
 if public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','accept')->>'state'<>'accepted' then raise exception 'Creator consent failed';end if;
end$$;
reset role;
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'One consent accepted as all';end if;end$$;
select 'PASS creator alone cannot authorize all participants' result;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"30000000-0000-4000-8000-000000000001"}',true);
do $$begin begin perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','accept');raise exception 'Moderator consent override';exception when insufficient_privilege then null;end;end$$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"wrong"}',true);
do $$begin begin perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','accept');raise exception 'Stale session allowed';exception when insufficient_privilege then null;end;end$$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000002"}',true);
do $$begin
 begin perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('c',64),'public_preview','accept');raise exception 'Wrong content hash accepted';exception when insufficient_privilege then null;end;
 begin perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'gift_locked','accept');raise exception 'Wrong scope accepted';exception when insufficient_privilege then null;end;
 if public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','accept')->>'state'<>'accepted' then raise exception 'Actual participant not accepted';end if;
 perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','accept');
end$$;
reset role;
do $$begin
 if not babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') or (select count(*) from babo_internal.publication_participant_consents where asset_id='70000000-0000-4000-8000-000000000001')<>2 then raise exception 'Full synthetic consent/idempotency failed';end if;
end$$;
select 'PASS exact hash/scope, session, no moderator override, both participants, idempotency' result;
-- Paid/locked video does not qualify through age-only participant case.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000003"}',true);
select public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000002',repeat('b',64),'gift_locked','accept');
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000004"}',true);
do $$begin begin perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000002',repeat('b',64),'gift_locked','accept');raise exception 'Age-only evidence accepted';exception when insufficient_privilege then null;end;end$$;
reset role;
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','gift_locked') then raise exception 'Age-only participant eligible';end if;end$$;
select 'PASS independent identity required for every participant in gift-locked video' result;
-- Content version, bucket, owner, exact visibility, penalties and manifest sealing.
do $$begin
 begin update babo_internal.publication_consent_assets set content_sha256=repeat('d',64) where id='70000000-0000-4000-8000-000000000001';raise exception 'Asset hash changed';exception when sqlstate '55000' then null;end;
 begin insert into babo_internal.publication_participant_manifest(asset_id,participant_id,identity_case_id) values('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','40000000-0000-4000-8000-000000000003');raise exception 'Manifest added after review';exception when sqlstate '55000' then null;end;
end$$;
update storage.objects set version='v2' where id='60000000-0000-4000-8000-000000000001';
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Changed bytes/version still eligible';end if;end$$;
update storage.objects set version='v1',owner_id='other' where id='60000000-0000-4000-8000-000000000001';
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Foreign owner still eligible';end if;end$$;
update storage.objects set owner_id='10000000-0000-4000-8000-000000000003' where id='60000000-0000-4000-8000-000000000001';
update storage.buckets set public=true where id='post-images';
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Public bucket allowed';end if;end$$;
update storage.buckets set public=false where id='post-images';
update public.creator_posts set requested_visibility='gift_locked' where id='50000000-0000-4000-8000-000000000001';
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Changed audience allowed';end if;end$$;
update public.creator_posts set requested_visibility='public_preview' where id='50000000-0000-4000-8000-000000000001';
insert into public.babo_penalties(id,target_id,kind) values('80000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','ban');
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Banned participant still eligible';end if;end$$;
insert into public.babo_appeals(penalty_id,status) values('80000000-0000-4000-8000-000000000001','accepted');
do $$begin if not babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Accepted appeal not honored';end if;end$$;
select 'PASS immutable manifest, version, owner, private bucket, audience, penalty and appeal' result;
update public.babo_identity_cases set provider_outcome='revoked' where id='40000000-0000-4000-8000-000000000002';
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Revoked identity still qualifies';end if;end$$;
update babo_internal.publication_consent_release set enabled=false;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000002"}',true);
do $$begin if public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','withdraw')->>'state'<>'withdrawn' then raise exception 'Consent revocation blocked when gate or identity revoked';end if;end$$;
reset role;
update public.babo_identity_cases set provider_outcome='completed' where id='40000000-0000-4000-8000-000000000002';
update babo_internal.publication_consent_release set enabled=true;
set local role authenticated;
do $$begin begin perform public.babo_candidate_publication_consent('70000000-0000-4000-8000-000000000001',repeat('a',64),'public_preview','accept');raise exception 'Revoked consent restored without a new asset';exception when insufficient_privilege then null;end;end$$;
reset role;
do $$begin if babo_internal.publication_consent_eligible('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','public_preview') then raise exception 'Withdrawn consent qualifies';end if;end$$;
select 'PASS identity revocation, withdrawal during closure and no automatic re-consent' result;
-- The existing restrictive holds always win even during a synthetic lab test.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000003"}',true);
do $$begin
 begin insert into public.creator_posts(creator_id) values(auth.uid());raise exception 'Public release hold removed';exception when insufficient_privilege then null;end;
 begin insert into storage.objects(bucket_id) values('post-images');raise exception 'Media release hold removed';exception when insufficient_privilege then null;end;
end$$;
reset role;
rollback;
do $$begin if (select enabled from babo_internal.publication_consent_release where singleton) or exists(select 1 from babo_internal.publication_consent_assets) or exists(select 1 from babo_internal.publication_participant_consents) then raise exception 'Synthetic state persisted';end if;end$$;
select 'PASS all states rolled back, holds remain closed, no media or financial event' result;
