begin;
-- Run in a transaction and roll back. No actual user or session modified.
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at)
values('baba0000-0000-4000-8000-000000000001','mfa-qa-official@example.test','authenticated','authenticated',now(),now(),now());
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
values('baba0000-0000-4000-8000-000000000002','baba0000-0000-4000-8000-000000000001','totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal,not_after,created_at,updated_at)
values('baba0000-0000-4000-8000-000000000003','baba0000-0000-4000-8000-000000000001','baba0000-0000-4000-8000-000000000002','aal2',now()+interval '10 minutes',now(),now());
set local role authenticated;
do $qa$
begin
 perform set_config('request.jwt.claims','{"sub":"baba0000-0000-4000-8000-000000000001","aal":"aal2","session_id":"baba0000-0000-4000-8000-000000000003","role":"authenticated"}',true);
 if not babo_internal.active_aal2_session() then raise exception 'Valid session denied'; end if;
 perform set_config('request.jwt.claims','{"sub":"baba0000-0000-4000-8000-000000000001","aal":"aal1","session_id":"baba0000-0000-4000-8000-000000000003","role":"authenticated"}',true);
 if babo_internal.active_aal2_session() then raise exception 'AAL1 accepted'; end if;
 perform set_config('request.jwt.claims','{"sub":"baba0000-0000-4000-8000-000000000001","aal":"aal2","session_id":"invalid","role":"authenticated"}',true);
 if babo_internal.active_aal2_session() then raise exception 'Malformed session accepted'; end if;
 perform set_config('request.jwt.claims','{"sub":"baba0000-0000-4000-8000-000000000004","aal":"aal2","session_id":"baba0000-0000-4000-8000-000000000003","role":"authenticated"}',true);
 if babo_internal.active_aal2_session() then raise exception 'Wrong user accepted'; end if;
 perform set_config('request.jwt.claims','{"sub":"baba0000-0000-4000-8000-000000000001","aal":"aal2","session_id":"baba0000-0000-4000-8000-000000000003","role":"authenticated"}',true);
end $qa$;
reset role;
update auth.sessions set not_after=now()-interval '1 minute' where id='baba0000-0000-4000-8000-000000000003';
set local role authenticated;
do $qa$begin if babo_internal.active_aal2_session() then raise exception 'Expired session accepted'; end if;end$qa$;
reset role;
update auth.sessions set not_after=now()+interval '1 minute' where id='baba0000-0000-4000-8000-000000000003';
update auth.mfa_factors set status='unverified' where id='baba0000-0000-4000-8000-000000000002';
set local role authenticated;
do $qa$begin if babo_internal.active_aal2_session() then raise exception 'Unverified factor accepted'; end if;end$qa$;
reset role;
delete from auth.sessions where id='baba0000-0000-4000-8000-000000000003';
set local role authenticated;
do $qa$begin if babo_internal.active_aal2_session() then raise exception 'Revoked session accepted'; end if;end$qa$;
reset role;
rollback;
select 'PASS: active MFA and denial scenarios' as result;
