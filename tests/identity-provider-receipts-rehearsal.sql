-- Append BEFORE the draft's ROLLBACK for an isolated beta transaction only.
-- Synthetic IDs, no real account foreign keys or identity data.
do $$
declare
 a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
 u uuid:='00000000-0000-4000-8000-000000000010'; v uuid:='00000000-0000-4000-8000-000000000011';
 t bigint; tb bigint; tc bigint; ok boolean;
 c uuid:='00000000-0000-4000-8000-000000000004'; d uuid:='00000000-0000-4000-8000-000000000005';
begin
 if babo_identity_intake_draft.register_attempt(a,u,'synthetic','production','session_001','subject_001','version_001','identity')<>'conflict' then raise exception 'production attempt accepted'; end if;
 if babo_identity_intake_draft.register_attempt(a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity')<>'applied' then raise exception 'register'; end if;
 if babo_identity_intake_draft.register_attempt(a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity')<>'duplicate' then raise exception 'registration replay'; end if;
 if babo_identity_intake_draft.register_attempt(a,u,'synthetic','sandbox','session_001','subject_999','version_001','identity')<>'conflict' then raise exception 'subject replacement'; end if;
 select created_at into t from babo_identity_intake_draft.attempts where case_id=a;
 if babo_identity_intake_draft.record_decision('event_001',a,u,'synthetic','sandbox','session_001','subject_999','version_001','identity',2,t,t+60000,'completed',true,true,true,null,true,true)<>'conflict' then raise exception 'wrong subject'; end if;
 if babo_identity_intake_draft.record_decision('event_001',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',2,t,t+60000,'completed',true,true,true,null,true,true)<>'applied' then raise exception 'decision'; end if;
 if babo_identity_intake_draft.record_decision('event_001',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',2,t,t+60000,'completed',true,true,true,null,true,true)<>'duplicate' then raise exception 'event replay'; end if;
 if babo_identity_intake_draft.record_decision('event_002',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',2,t,t+60000,'completed',true,true,true,null,true,true)<>'duplicate' then raise exception 'revision replay'; end if;
 if babo_identity_intake_draft.record_decision('event_003',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',2,t,t+60000,'completed',true,true,false,null,true,true)<>'conflict' then raise exception 'revision mutation'; end if;
 if babo_identity_intake_draft.record_decision('event_004',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',1,t,t+60000,'completed',true,true,true,null,true,true)<>'stale' then raise exception 'stale revision'; end if;
 if babo_identity_intake_draft.record_decision('event_005',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',3,t,null,'revoked',null,null,null,null,null,null)<>'applied' then raise exception 'revocation'; end if;
 if babo_identity_intake_draft.record_decision('event_006',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',4,t,t+60000,'completed',true,true,true,null,true,true)<>'conflict' then raise exception 'terminal resurrected'; end if;
 if babo_identity_intake_draft.register_attempt(b,u,'synthetic','sandbox','session_002','subject_002','version_001','identity')<>'applied' then raise exception 'new attempt'; end if;
 if babo_identity_intake_draft.record_decision('event_007',a,u,'synthetic','sandbox','session_001','subject_001','version_001','identity',4,t,t+60000,'completed',true,true,true,null,true,true)<>'conflict' then raise exception 'superseded write'; end if;
 select created_at into tb from babo_identity_intake_draft.attempts where case_id=b;
 if babo_identity_intake_draft.record_decision('event_001',b,u,'synthetic','sandbox','session_002','subject_002','version_001','identity',1,tb,tb+60000,'completed',true,true,true,null,true,true)<>'conflict' then raise exception 'cross-attempt replay'; end if;
 if babo_identity_intake_draft.record_decision('event_008',b,u,'synthetic','sandbox','session_002','subject_002','version_001','identity',1,tb,tb+60000,'completed',false,true,true,null,true,true)<>'applied' then raise exception 'negative outcome'; end if;
 if babo_identity_intake_draft.record_decision('event_009',b,u,'synthetic','sandbox','session_002','subject_002','version_001','identity',2,tb,tb+60000,'completed',true,true,true,null,true,true)<>'conflict' then raise exception 'adult denial reversed'; end if;
 if babo_identity_intake_draft.register_attempt('00000000-0000-4000-8000-000000000003',v,'synthetic','sandbox','session_002','subject_003','version_001','identity')<>'conflict' then raise exception 'duplicate provider session'; end if;
 if babo_identity_intake_draft.register_attempt(c,v,'synthetic','sandbox','session_004','subject_004','version_001','identity')<>'applied' then raise exception 'expiry case register'; end if;
 select created_at into tc from babo_identity_intake_draft.attempts where case_id=c;
 if babo_identity_intake_draft.record_decision('event_010',c,v,'synthetic','sandbox','session_004','subject_004','version_001','identity',1,tc,tc+1,'completed',true,true,true,null,true,true)<>'applied' then raise exception 'short validity'; end if;
 perform pg_catalog.pg_sleep(0.02);
 if babo_identity_intake_draft.record_decision('event_011',c,v,'synthetic','sandbox','session_004','subject_004','version_001','identity',2,tc,tc+60000,'completed',true,true,true,null,true,true)<>'conflict' then raise exception 'expired attempt revived'; end if;
 if babo_identity_intake_draft.register_attempt(d,v,'synthetic','sandbox','session_005','subject_005','version_001','identity')<>'applied' then raise exception 'manual review case register'; end if;
 select created_at into tc from babo_identity_intake_draft.attempts where case_id=d;
 if babo_identity_intake_draft.record_decision('event_012',d,v,'synthetic','sandbox','session_005','subject_005','version_001','identity',1,tc,null,'pending',null,null,null,null,null,null)<>'applied' then raise exception 'pending decision'; end if;
 update babo_identity_intake_draft.attempts set review_action='deny' where case_id=d;
 if babo_identity_intake_draft.record_decision('event_013',d,v,'synthetic','sandbox','session_005','subject_005','version_001','identity',2,tc,tc+60000,'completed',true,true,true,null,true,true)<>'conflict' then raise exception 'manual refusal bypassed'; end if;
 select count(*)=1 into ok from babo_identity_intake_draft.attempts where user_id=u and superseded_at is null;
 if not ok then raise exception 'multiple current cases'; end if;
 select count(*)=7 into ok from babo_identity_intake_draft.event_receipts;
 if not ok then raise exception 'unexpected receipts'; end if;
 if exists(select 1 from pg_catalog.pg_roles r where r.rolname in ('anon','authenticated','service_role') and
  (pg_catalog.has_schema_privilege(r.rolname,'babo_identity_intake_draft','USAGE')
   or pg_catalog.has_table_privilege(r.rolname,'babo_identity_intake_draft.attempts','SELECT,INSERT,UPDATE,DELETE')
   or pg_catalog.has_table_privilege(r.rolname,'babo_identity_intake_draft.event_receipts','SELECT,INSERT,UPDATE,DELETE')
   or exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='babo_identity_intake_draft' and pg_catalog.has_function_privilege(r.rolname,p.oid,'EXECUTE')))) then raise exception 'unexpected grant'; end if;
 if (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='babo_identity_intake_draft' and c.relkind='r' and c.relrowsecurity and c.relforcerowsecurity)<>2 then raise exception 'RLS not forced'; end if;
end $$;
