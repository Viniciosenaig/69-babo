-- Closed beta only, requires the accepted king1/king2 chat. All fixtures roll back.
begin;
select set_config('qa.thread',(select id::text from public.beta_chat_threads where state='accepted'
 and requester_id in(select user_id from beta_internal.chat_testers)
 and recipient_id in(select user_id from beta_internal.chat_testers) limit 1),true);
select set_config('qa.a',(select requester_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.b',(select recipient_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.outside',(select p.user_id::text from public.profiles p join auth.users u on u.id=p.user_id join beta_internal.invites i on i.email=lower(u.email) where not i.active and not exists(select 1 from beta_internal.chat_testers t where t.user_id=p.user_id) limit 1),true);
do $$ begin
 if (select enabled from beta_internal.call_release where singleton) or exists(select 1 from beta_internal.call_sessions) then raise exception 'Run before initial release';end if;
 if current_setting('qa.thread')='' or current_setting('qa.outside')='' then raise exception 'Missing QA fixtures';end if;
end $$;
update beta_internal.invites set active=true where email=(select lower(email) from auth.users where id=current_setting('qa.outside')::uuid);
-- Synthetic QA sessions only; the surrounding transaction rolls back every row.
select set_config('qa.a_session',gen_random_uuid()::text,true);
select set_config('qa.b_session',gen_random_uuid()::text,true);
select set_config('qa.outside_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,aal) values
 (current_setting('qa.a_session')::uuid,current_setting('qa.a')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.b_session')::uuid,current_setting('qa.b')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.outside_session')::uuid,current_setting('qa.outside')::uuid,now(),now(),now()+interval '1 hour','aal1');
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 if public.beta_call_ready() then raise exception 'Gate open before QA';end if;
 begin perform public.beta_call_action(current_setting('qa.thread')::uuid,'request');raise exception 'Closed gate bypass';exception when insufficient_privilege then null;end;
end $$;
reset role;
update beta_internal.call_release set enabled=true where singleton;
set local role authenticated;
do $$ declare t uuid:=current_setting('qa.thread')::uuid; a jsonb; c uuid; begin
 if not public.beta_call_ready() then raise exception 'Approved tester denied';end if;
 a:=public.beta_call_action(t,'request');c:=(a->'call'->>'id')::uuid;
 if a->'call'->>'state'<>'pending' or (a->>'test_coins')::integer<>300 then raise exception 'Wrong pending or premature charge';end if;
 perform set_config('qa.call',c::text,true);
 if public.beta_call_action(t,'request')->'call'->>'id'<>c::text then raise exception 'Duplicate call';end if;
 begin perform public.beta_call_action(t,'accept',c);raise exception 'Caller accepted own request';exception when insufficient_privilege then null;end;
 begin perform public.beta_call_action(t,'end',c);raise exception 'Pending call ended as billed';exception when invalid_parameter_value then null;end;
 begin perform public.beta_call_action(t,'accept',gen_random_uuid());raise exception 'Stale mutation';exception when invalid_parameter_value then null;end;
 begin perform test_coins from beta_internal.call_wallets;raise exception 'Direct wallet read';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.outside'),'session_id',current_setting('qa.outside_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 if public.beta_call_ready() then raise exception 'Outside tester admitted';end if;
 begin perform public.beta_call_action(current_setting('qa.thread')::uuid,'state');raise exception 'Outside tester saw call';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid; c uuid:=current_setting('qa.call')::uuid; a jsonb; begin
 if public.beta_call_action(t,'state')->'call'->>'id'<>c::text then raise exception 'Recipient cannot see invite';end if;
 begin perform public.beta_call_action(t,'cancel',c);raise exception 'Recipient cancelled rather than decline';exception when insufficient_privilege then null;end;
 a:=public.beta_call_action(t,'accept',c);
 if a->'call'->>'state'<>'active' or (a->>'test_coins')::int<>300 then raise exception 'Acceptance incorrect';end if;
end $$;
reset role;
-- Simulate 41 seconds of server time; exactly 20 complete 2-second units.
update beta_internal.call_sessions set requested_at=clock_timestamp()-interval '60 seconds',started_at=clock_timestamp()-interval '41 seconds' where id=current_setting('qa.call')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid; c uuid:=current_setting('qa.call')::uuid; a jsonb; begin
 a:=public.beta_call_action(t,'end',c);
 if a->'call'->>'state'<>'ended' or (a->'call'->>'charged_coins')::int<>20 or (a->>'test_coins')::int<>280
 or (a->'call'->>'creator_coins')::numeric<>6 or (a->'call'->>'platform_coins')::numeric<>14 then raise exception 'Timed settlement incorrect: %',a;end if;
 a:=public.beta_call_action(t,'end',c);
 if (a->>'test_coins')::int<>280 then raise exception 'Duplicate debit';end if;
 a:=public.beta_call_action(t,'request');perform set_config('qa.call2',a->'call'->>'id',true);
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare a jsonb; begin
 a:=public.beta_call_action(current_setting('qa.thread')::uuid,'accept',current_setting('qa.call2')::uuid);
 if (a->>'earned_test_coins')::numeric<>6 then raise exception 'Creator earnings not visible';end if;
end $$;
reset role;
-- Keep temporal ordering of the earlier settled fixture.
update beta_internal.call_sessions set requested_at=clock_timestamp()-interval '300 seconds',started_at=clock_timestamp()-interval '280 seconds' where id=current_setting('qa.call')::uuid;
update beta_internal.call_sessions set requested_at=clock_timestamp()-interval '200 seconds',started_at=clock_timestamp()-interval '180 seconds' where id=current_setting('qa.call2')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid; a jsonb; begin
 a:=public.beta_call_action(t,'state');
 if a->'call'->>'state'<>'ended' or (a->'call'->>'seconds')::int<>120 or (a->'call'->>'charged_coins')::int<>60 or (a->>'test_coins')::int<>220 then raise exception 'Cap incorrect: %',a;end if;
 a:=public.beta_call_action(t,'request');perform set_config('qa.call3',a->'call'->>'id',true);
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare a jsonb; begin
 a:=public.beta_call_action(current_setting('qa.thread')::uuid,'decline',current_setting('qa.call3')::uuid);
 if a->'call'->>'state'<>'declined' or (a->'call'->>'charged_coins')::int<>0 then raise exception 'Decline charged';end if;
end $$;
reset role;
-- Test expiration and gate shutdown without removing user data.
update beta_internal.call_sessions set requested_at=clock_timestamp()-interval '10 minutes' where thread_id=current_setting('qa.thread')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare a jsonb; begin
 a:=public.beta_call_action(current_setting('qa.thread')::uuid,'request');perform set_config('qa.call5',a->'call'->>'id',true);
end $$;
reset role;
update beta_internal.call_sessions set requested_at=clock_timestamp()-interval '4 minutes' where id=current_setting('qa.call5')::uuid;
set local role authenticated;
do $$ declare t uuid:=current_setting('qa.thread')::uuid; a jsonb; begin
 a:=public.beta_call_action(t,'state');
 if a->'call'->>'state'<>'expired' or (a->'call'->>'charged_coins')::int<>0 then raise exception 'Pending timeout failed';end if;
 a:=public.beta_call_action(t,'request');perform set_config('qa.call6',a->'call'->>'id',true);
end $$;
reset role;
update beta_internal.call_release set enabled=false where singleton;
do $$ begin
 if (select state from beta_internal.call_sessions where id=current_setting('qa.call6')::uuid)<>'cancelled' then raise exception 'Closing gate did not cancel open invite';end if;
 if (select test_coins from beta_internal.call_wallets where user_id=current_setting('qa.a')::uuid)<>220 then raise exception 'Closing gate debited funds';end if;
end $$;
update beta_internal.call_release set enabled=true where singleton;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare a jsonb; begin
 a:=public.beta_call_action(current_setting('qa.thread')::uuid,'request');perform set_config('qa.call4',a->'call'->>'id',true);
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 perform public.beta_call_action(current_setting('qa.thread')::uuid,'accept',current_setting('qa.call4')::uuid);
end $$;
insert into public.babo_blocks(blocked_id) values(current_setting('qa.a')::uuid);
do $$ begin
 begin perform public.beta_call_action(current_setting('qa.thread')::uuid,'state');raise exception 'Blocked pair retained access';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select state from beta_internal.call_sessions where id=current_setting('qa.call4')::uuid)<>'cancelled' then raise exception 'Blocked call not cancelled';end if;
 if (select test_coins from beta_internal.call_wallets where user_id=current_setting('qa.a')::uuid)<>220 then raise exception 'Block debit';end if;
end $$;
rollback;
select 'PASS: gate, participants, accept, duplicate protection, timed debit, 70/30, cap, expire, decline, blocked cancellation; all rolled back' as result;
