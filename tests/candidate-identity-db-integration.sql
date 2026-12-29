-- Only in disposable CI: synthetic identity-provider outcomes. No verification of a real person.
begin;
insert into public.babo_identity_cases(user_id,provider,provider_session_id,environment,provider_outcome,decision_scope,adult_confirmed,document_confirmed,liveness_confirmed,face_match_confirmed,registry_match_confirmed,holder_confirmed,review_action)
select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'qa-fixture','fictional-session-'||n,environment,outcome,scope,adult,doc,live,face,registry,holder,review from (values
 (2,'production','completed','age',true,false,false,false,true,true,null),
 (3,'production','completed','identity',true,true,true,true,false,false,null),
 (4,'sandbox','completed','identity',true,true,true,true,true,true,null),
 (5,'production','completed','identity',false,true,true,true,true,true,null),
 (6,'production','completed','identity',true,true,false,true,false,false,null),
 (7,'production','expired','identity',true,true,true,true,true,true,null),
 (8,'production','revoked','identity',true,true,true,true,true,true,null),
 (9,'production','completed','age',true,false,false,false,true,false,null),
 (10,'production','pending','identity',true,true,true,true,false,false,null),
 (11,'production','completed','identity',true,true,true,true,false,false,'retry'),
 (12,'production','completed','identity',true,true,true,true,false,false,'deny')
 ) v(n,environment,outcome,scope,adult,doc,live,face,registry,holder,review);
do $$begin
 if exists(select 1 from (values (2,'age_verified'),(3,'verified'),(4,'test_only'),(5,'denied'),(6,'review_required'),(7,'expired'),(8,'expired'),(9,'review_required'),(10,'pending'),(11,'retry_required'),(12,'denied')) expected(n,status)
 left join public.babo_identity_cases c on c.user_id=('10000000-0000-4000-8000-'||lpad(expected.n::text,12,'0'))::uuid where c.access_status is distinct from expected.status)
 then raise exception 'Access status matrix mismatch';end if;
end$$;
select 'PASS eleven outcomes: sandbox, minor, age-only, evidence, revoked, pending, retry and deny' result;

-- Creator must have independent production-scope identity. Even a privileged
-- backend cannot accidentally create content/creditable payout for age-only cases.
set local role service_role;
do $$declare n integer; actor uuid; begin
 for n in 2..12 loop
  actor:=('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
  if n=3 then
   insert into public.creator_posts(creator_id) values(actor);
   insert into public.bab_payouts(creator_id,status) values(actor,'pending');
  else
   begin insert into public.creator_posts(creator_id) values(actor);raise exception 'Creator eligibility bypass %',n;exception when insufficient_privilege then null;end;
   begin insert into public.posts(creator_id) values(actor);raise exception 'Legacy creator eligibility bypass %',n;exception when insufficient_privilege then null;end;
   begin insert into public.bab_payouts(creator_id,status) values(actor,'pending');raise exception 'Payout eligibility bypass %',n;exception when insufficient_privilege then null;end;
  end if;
 end loop;
end$$;
reset role;
select 'PASS creator and payout guards reject every case except verified identity (synthetic backend only)' result;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000002"}',true);
do $$begin
 if (select count(*) from public.babo_identity_cases)<>1 then raise exception 'Invalid own identity read';end if;
 begin insert into public.babo_identity_requests(request_version) values('beta-identity-2026-12-18');raise exception 'Request without acknowledgement';exception when insufficient_privilege then null;end;
 insert into public.babo_safety_acknowledgements(version,adult_declared,content_rules_accepted) values('beta-safety-2026-12-18',true,true);
 insert into public.babo_identity_requests(request_version) values('beta-identity-2026-12-18');
 if (select count(*) from public.babo_identity_requests)<>1 then raise exception 'Own identity request not recorded';end if;
 begin update public.babo_identity_cases set document_confirmed=true where user_id=auth.uid();raise exception 'User altered verification evidence';exception when insufficient_privilege then null;end;
 begin insert into public.babo_identity_cases(user_id,provider,provider_session_id,environment,provider_outcome) values(auth.uid(),'qa','fake','production','completed');raise exception 'User invented provider case';exception when insufficient_privilege then null;end;
end$$;
select 'PASS valid self acknowledgement/request is not independent proof and cannot alter provider evidence' result;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"missing"}',true);
do $$declare n bigint;begin
 if exists(select 1 from public.babo_identity_cases) or exists(select 1 from public.babo_identity_requests) or exists(select 1 from public.babo_safety_acknowledgements) then raise exception 'Stale identity exposed';end if;
 delete from public.babo_identity_requests;get diagnostics n=row_count;if n<>0 then raise exception 'Stale request cancellation';end if;
 begin insert into public.babo_safety_acknowledgements(version,adult_declared,content_rules_accepted) values('beta-safety-2026-12-18',true,true);raise exception 'Stale acknowledgement';exception when insufficient_privilege then null;end;
end$$;
select 'PASS expired/missing session cannot see, cancel or acknowledge identity' result;

-- Even a verified creator account cannot open the held commercial media routes.
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000003"}',true);
do $$begin
 begin insert into public.creator_posts(creator_id) values(auth.uid());raise exception 'Creator release hold lost';exception when insufficient_privilege then null;end;
 begin insert into public.posts(creator_id) values(auth.uid());raise exception 'Legacy release hold lost';exception when insufficient_privilege then null;end;
 begin insert into storage.objects(bucket_id) values('post-videos');raise exception 'Media release hold lost';exception when insufficient_privilege then null;end;
 begin insert into storage.objects(bucket_id) values('post-images');raise exception 'Image release hold lost';exception when insufficient_privilege then null;end;
end$$;
select 'PASS verification does not lift publication or private media release holds' result;

select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"missing"}',true);
do $$declare n bigint;begin
 if exists(select 1 from public.babo_identity_cases) or babo_internal.identity_review_decision_guard() then raise exception 'Claim-only MFA allows review';end if;
 update public.babo_identity_cases set review_action='deny' where user_id='10000000-0000-4000-8000-000000000006';get diagnostics n=row_count;if n<>0 then raise exception 'Claim-only admin decided';end if;
end$$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"30000000-0000-4000-8000-000000000001"}',true);
do $$declare n bigint;begin
 if not babo_internal.identity_review_decision_guard() or (select count(*) from public.babo_identity_cases where access_status='review_required')<>2 then raise exception 'Legitimate review denied';end if;
 begin update public.babo_identity_cases set review_action='approve' where user_id='10000000-0000-4000-8000-000000000006';raise exception 'Manual approval allowed';exception when insufficient_privilege or check_violation then null;end;
 update public.babo_identity_cases set review_action='retry' where user_id='10000000-0000-4000-8000-000000000006';get diagnostics n=row_count;if n<>1 then raise exception 'Valid retry denied';end if;
end$$;
reset role;
do $$begin if not exists(select 1 from public.babo_identity_cases where user_id='10000000-0000-4000-8000-000000000006' and access_status='retry_required' and reviewed_at is not null and reviewed_by='10000000-0000-4000-8000-000000000001') then raise exception 'Review audit absent';end if;end$$;
select 'PASS actual staff MFA is required; retry audit is server stamped and approval impossible' result;

update auth.mfa_factors set status='unverified' where id='20000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$begin if exists(select 1 from public.babo_identity_cases) or babo_internal.identity_review_decision_guard() then raise exception 'Revoked factor still reviews';end if;end$$;
reset role;
update auth.mfa_factors set status='verified' where id='20000000-0000-4000-8000-000000000001';
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='30000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$begin if babo_internal.identity_review_decision_guard() then raise exception 'Expired MFA session allowed';end if;end$$;
reset role;
update auth.sessions set not_after=clock_timestamp()+interval '5 minutes' where id='30000000-0000-4000-8000-000000000001';
delete from public.user_roles where user_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$begin if babo_internal.identity_review_decision_guard() then raise exception 'Revoked administrator allowed';end if;end$$;
reset role;
select 'PASS live factor, role and clock expiry checked' result;
rollback;
select 'PASS all synthetic evidence rolled back' result;
