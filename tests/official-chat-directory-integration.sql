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

insert into public.profiles(user_id,username,display_name) values
('cafe0000-0000-4000-8000-000000000001','qa_chat_a','QA A'),
('cafe0000-0000-4000-8000-000000000002','qa_chat_b','QA B'),
('cafe0000-0000-4000-8000-000000000003','qa_chat_c','QA C')
on conflict(user_id) do update set username=excluded.username,display_name=excluded.display_name;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000001","session_id":"cafe0000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}',true);
do $$begin
 if exists(select 1 from public.babo_official_chat_directory('')) then raise exception 'closed directory exposed';end if;
 begin perform public.babo_official_chat_set_discoverable(true);raise exception 'closed opt-in';exception when insufficient_privilege then null;end;
end$$;
reset role;
update babo_internal.official_chat_release set enabled=true where singleton;
set local role authenticated;
select public.babo_official_chat_set_discoverable(true);
do $$begin if exists(select 1 from public.babo_official_chat_directory('')) then raise exception 'self or non-opted-in visible';end if;end$$;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000002","session_id":"cafe0000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
do $$begin
 if (select count(*) from public.babo_official_chat_directory('qa_chat_a'))<>1 then raise exception 'opted-in profile missing';end if;
 if exists(select 1 from public.babo_official_chat_directory('qa_chat_c')) then raise exception 'sandbox visible';end if;
end$$;
select public.babo_official_chat_set_discoverable(true);
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000001","session_id":"cafe0000-0000-4000-8000-000000000011","role":"authenticated","aal":"aal1"}',true);
do $$begin if (select count(*) from public.babo_official_chat_directory('qa_chat_b'))<>1 then raise exception 'second opt-in missing';end if;end$$;
insert into public.babo_blocks(blocked_id) values('cafe0000-0000-4000-8000-000000000002');
do $$begin if exists(select 1 from public.babo_official_chat_directory('qa_chat_b')) then raise exception 'blocked profile visible';end if;end$$;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000002","session_id":"cafe0000-0000-4000-8000-000000000012","role":"authenticated","aal":"aal1"}',true);
do $$begin if exists(select 1 from public.babo_official_chat_directory('qa_chat_a')) then raise exception 'reverse block visible';end if;end$$;
select public.babo_official_chat_set_discoverable(false);
do $$begin if public.babo_official_chat_discoverable() then raise exception 'opt-out failed';end if;end$$;
select set_config('request.jwt.claims','{"sub":"cafe0000-0000-4000-8000-000000000003","session_id":"cafe0000-0000-4000-8000-000000000013","role":"authenticated","aal":"aal1"}',true);
do $$begin
 if exists(select 1 from public.babo_official_chat_directory('')) then raise exception 'sandbox directory access';end if;
 begin perform public.babo_official_chat_set_discoverable(true);raise exception 'sandbox opt-in';exception when insufficient_privilege then null;end;
end$$;
reset role;
rollback;
select 'PASS private directory opt-in, blocked users and age filter' as result;
