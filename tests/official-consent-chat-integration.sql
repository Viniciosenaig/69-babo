begin;
-- Only in a transaction. Synthetic accounts, synthetic verification outcomes and sessions.
-- No real account, vendor or content is touched; gate change is never committed.
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at) values
('cafe0000-0000-4000-8000-000000000001','chat-a@example.test','authenticated','authenticated',now(),now(),now()),
('cafe0000-0000-4000-8000-000000000002','chat-b@example.test','authenticated','authenticated',now(),now(),now()),
('cafe0000-0000-4000-8000-000000000003','chat-c@example.test','authenticated','authenticated',now(),now(),now());
insert into auth.sessions(id,user_id,aal,not_after,created_at,updated_at) values
('cafe0000-0000-4000-8000-000000000011','cafe0000-0000-4000-8000-000000000001','aal1',now()+interval '10 minutes',now(),now()),
('cafe0000-0000-4000-8000-000000000012','cafe0000-0000-4000-8000-000000000002','aal1',now()+interval '10 minutes',now(),now()),
('cafe0000-0000-4000-8000-000000000013','cafe0000-0000-4000-8000-000000000003','aal1',now()+interval '10 minutes',now(),now());
insert into public.babo_identity_cases(user_id,provider,provider_session_id,environment,provider_outcome,decision_scope,adult_confirmed,registry_match_confirmed,holder_confirmed) values
('cafe0000-0000-4000-8000-000000000001','qa','qa-a','production','completed','age',true,true,true),
('cafe0000-0000-4000-8000-000000000002','qa','qa-b','production','completed','age',true,true,true),
('cafe0000-0000-4000-8000-000000000003','qa','qa-c','sandbox','completed','age',true,true,true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000001","session_id":"cafe0000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}',true);
do $$begin
 if public.babo_official_chat_ready() then raise exception 'gate unexpectedly open';end if;
 begin perform public.babo_official_chat_request('cafe0000-0000-4000-8000-000000000002');raise exception 'gate bypass';exception when insufficient_privilege then null;end;
end$$;
reset role;
update babo_internal.official_chat_release set enabled=true where singleton;
set local role authenticated;
do $$begin
 if not public.babo_official_chat_ready() then raise exception 'eligible test session blocked';end if;
 begin perform public.babo_official_chat_request('cafe0000-0000-4000-8000-000000000003');raise exception 'sandbox recipient allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('qa.thread',public.babo_official_chat_request('cafe0000-0000-4000-8000-000000000002')::text,true);
do $$begin
 if public.babo_official_chat_request('cafe0000-0000-4000-8000-000000000002')::text<>current_setting('qa.thread') then raise exception 'duplicate pair';end if;
 begin perform public.babo_official_chat_send(current_setting('qa.thread')::uuid,'before consent');raise exception 'pre-consent send';exception when insufficient_privilege then null;end;
 begin perform public.babo_official_chat_decide(current_setting('qa.thread')::uuid,true);raise exception 'sender self-accept';exception when insufficient_privilege then null;end;
 begin insert into public.babo_chat_texts(thread_id,sender_id,body) values(current_setting('qa.thread')::uuid,auth.uid(),'direct');raise exception 'direct insert accepted';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000002","session_id":"cafe0000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
select public.babo_official_chat_decide(current_setting('qa.thread')::uuid,true);
select public.babo_official_chat_send(current_setting('qa.thread')::uuid,'Synthetic test message');
do $$begin if (select count(*) from public.babo_chat_texts where thread_id=current_setting('qa.thread')::uuid)<>1 then raise exception 'recipient read failed';end if;end$$;
reset role;
update public.babo_identity_cases set environment='production' where user_id='cafe0000-0000-4000-8000-000000000003';
insert into public.user_roles(user_id,role) values('cafe0000-0000-4000-8000-000000000003','admin') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000003","session_id":"cafe0000-0000-4000-8000-000000000013","role":"authenticated","aal":"aal1"}',true);
do $$begin
 if not public.babo_official_chat_ready() then raise exception 'third fixture invalid';end if;
 if exists(select 1 from public.babo_chat_threads where id=current_setting('qa.thread')::uuid) or exists(select 1 from public.babo_chat_texts where thread_id=current_setting('qa.thread')::uuid) then raise exception 'third party leak';end if;
 begin perform public.babo_official_chat_send(current_setting('qa.thread')::uuid,'intrusion');raise exception 'third party send';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000001","session_id":"cafe0000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}',true);
do $$begin if (select count(*) from public.babo_chat_texts where thread_id=current_setting('qa.thread')::uuid)<>1 then raise exception 'sender read failed';end if;end$$;
insert into public.babo_blocks(blocked_id) values('cafe0000-0000-4000-8000-000000000002');
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000002","session_id":"cafe0000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
do $$begin
 begin perform public.babo_official_chat_send(current_setting('qa.thread')::uuid,'blocked');raise exception 'block bypass';exception when insufficient_privilege then null;end;
end$$;
select public.babo_official_chat_close(current_setting('qa.thread')::uuid);
reset role;
delete from public.babo_blocks where blocker_id='cafe0000-0000-4000-8000-000000000001' and blocked_id='cafe0000-0000-4000-8000-000000000002';
set local role authenticated;
do $$begin
 begin perform public.babo_official_chat_send(current_setting('qa.thread')::uuid,'closed');raise exception 'withdrawal bypass';exception when insufficient_privilege then null;end;
 if (select count(*) from public.babo_chat_texts where thread_id=current_setting('qa.thread')::uuid)<>1 then raise exception 'history missing';end if;
end$$;
reset role;
update auth.sessions set not_after=now()-interval '1 minute' where id='cafe0000-0000-4000-8000-000000000012';
set local role authenticated;
do $$begin if public.babo_official_chat_ready() or exists(select 1 from public.babo_chat_texts) then raise exception 'expired session read';end if;end$$;
reset role;
rollback;
select 'PASS: consent, adult verification, isolation, blocking, withdrawal and session expiry' as result;
