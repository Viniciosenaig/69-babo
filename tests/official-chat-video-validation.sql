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

update public.babo_identity_cases set decision_scope='identity',document_confirmed=true,liveness_confirmed=true,face_match_confirmed=true where user_id='cafe0000-0000-4000-8000-000000000001';
insert into public.babo_creator_levels(user_id,level_id) values('cafe0000-0000-4000-8000-000000000001','beginner') on conflict(user_id) do update set level_id='beginner';
insert into public.babo_chat_threads(id,requester_id,recipient_id,state,accepted_at) values('cafe0000-0000-4000-8000-000000000099','cafe0000-0000-4000-8000-000000000001','cafe0000-0000-4000-8000-000000000002','accepted',now());
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000001","session_id":"cafe0000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}',true);
do $$begin
 if babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',30) then raise exception 'media gate bypass';end if;
 if has_function_privilege('authenticated','babo_internal.official_chat_video_offer_valid(uuid,integer)','EXECUTE') or has_function_privilege('anon','babo_internal.official_chat_video_offer_valid(uuid,integer)','EXECUTE') then raise exception 'internal function exposed';end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='babo_chat_media_closed_read' and permissive='RESTRICTIVE' and cmd='SELECT') then raise exception 'storage read hold missing';end if;
end$$;
update babo_internal.official_chat_release set enabled=true where singleton;
update babo_internal.official_chat_media_release set enabled=true where singleton;
do $$begin
 if not babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',30) or not babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',100) then raise exception 'eligible creator at allowed price rejected';end if;
 if babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',29) or babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',101) or babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',0) or babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',null) then raise exception 'invalid price accepted';end if;
end$$;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000002","session_id":"cafe0000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
do $$begin if babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',30) then raise exception 'age only allowed to sell';end if;end$$;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000001","session_id":"cafe0000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}',true);
insert into public.babo_blocks(blocker_id,blocked_id) values('cafe0000-0000-4000-8000-000000000002','cafe0000-0000-4000-8000-000000000001');
do $$begin if babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',30) then raise exception 'blocked peer allowed';end if;end$$;
delete from public.babo_blocks where blocker_id='cafe0000-0000-4000-8000-000000000002' and blocked_id='cafe0000-0000-4000-8000-000000000001';
update public.babo_chat_threads set state='closed' where id='cafe0000-0000-4000-8000-000000000099';
do $$begin if babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',30) then raise exception 'closed consent allowed';end if;end$$;
update public.babo_chat_threads set state='accepted' where id='cafe0000-0000-4000-8000-000000000099';
update public.babo_identity_cases set provider_outcome='revoked' where user_id='cafe0000-0000-4000-8000-000000000001';
do $$begin if babo_internal.official_chat_video_offer_valid('cafe0000-0000-4000-8000-000000000099',30) then raise exception 'revoked creator allowed';end if;end$$;
rollback;
select 'PASS: closed media, pricing limits, identity, consent, block and revocation' as result;
