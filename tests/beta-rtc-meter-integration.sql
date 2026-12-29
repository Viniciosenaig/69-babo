-- Beta only; all changes, test wallets and synthetic signalling rolled back.
begin;
select set_config('qa.thread',(select id::text from public.beta_chat_threads where state='accepted' and requester_id in(select user_id from beta_internal.chat_testers) and recipient_id in(select user_id from beta_internal.chat_testers) limit 1),true);
select set_config('qa.a',(select requester_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.b',(select recipient_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.sdp',E'v=0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\nm=video 9 UDP/TLS/RTP/SAVPF 96\na=test',true);
do $$ begin
 if (select enabled from beta_internal.rtc_meter_release where singleton) or exists(select 1 from beta_internal.rtc_sessions where state in('pending','accepted')) or (select count(*) from beta_internal.rtc_meter_wallets where available_test_coins=300)<>2 then raise exception 'Unsafe test fixture';end if;
end $$;
-- Synthetic QA sessions only; the surrounding transaction rolls back every row.
select set_config('qa.a_session',gen_random_uuid()::text,true);
select set_config('qa.b_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,aal) values
 (current_setting('qa.a_session')::uuid,current_setting('qa.a')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.b_session')::uuid,current_setting('qa.b')::uuid,now(),now(),now()+interval '1 hour','aal1');
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid; begin
 begin perform public.beta_rtc_action(t,'request_paid');raise exception 'Closed gate bypass';exception when insufficient_privilege then null;end;
 begin perform available_test_coins from beta_internal.rtc_meter_wallets;raise exception 'Wallet direct access';exception when insufficient_privilege then null;end;
end $$;
reset role;
update beta_internal.rtc_meter_release set enabled=true where singleton;
set local role authenticated;
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid;a jsonb;begin
 a:=public.beta_rtc_action(t,'request_paid');c:=(a->'call'->>'id')::uuid;perform set_config('qa.rtc',c::text,true);
 if a->>'meter_balance'<>'240' or a->'meter'->>'held'<>'60' or a->'meter'->>'cost'<>'0' then raise exception 'Reserve wrong';end if;
 a:=public.beta_rtc_action(t,'request_paid');if a->>'meter_balance'<>'240' or a->'call'->>'id'<>c::text then raise exception 'Duplicate reserve';end if;
 begin perform public.beta_rtc_action(t,'request');raise exception 'Mode switch';exception when invalid_parameter_value then null;end;
 begin perform public.beta_rtc_action(t,'accept_paid',c);raise exception 'Caller accepted';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;a jsonb;begin
 a:=public.beta_rtc_action(t,'state');if a->'meter'->>'cost' is not null or a->'meter'->>'held'<>'0' or a->>'meter_balance'<>'300' then raise exception 'Peer balance leaked';end if;
 begin perform public.beta_rtc_action(t,'accept',c);raise exception 'Free accept bypass';exception when invalid_parameter_value then null;end;
 perform public.beta_rtc_action(t,'accept_paid',c);perform public.beta_rtc_action(t,'ready',c);
 begin perform public.beta_rtc_action(t,'meter',c);raise exception 'Meter before media';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;begin
 perform public.beta_rtc_action(t,'ready',c);perform public.beta_rtc_action(t,'offer',c,current_setting('qa.sdp'));
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'answer',current_setting('qa.rtc')::uuid,current_setting('qa.sdp')) is not null;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;a jsonb;begin
 perform public.beta_rtc_action(t,'ack',c);a:=public.beta_rtc_action(t,'connected',c);
 if a->'meter'->>'started'<>'false' then raise exception 'Started with only one connected';end if;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare a jsonb;begin
 a:=public.beta_rtc_action(current_setting('qa.thread')::uuid,'connected',current_setting('qa.rtc')::uuid);if a->'meter'->>'started'<>'true' then raise exception 'Both reports did not start';end if;
end $$;
reset role;
-- Backdate only server-owned test clock fields inside this rolled-back QA transaction.
update beta_internal.rtc_sessions set meter_started_at=clock_timestamp()-interval '31 seconds',caller_media_seen=clock_timestamp()-interval '1 second',callee_media_seen=clock_timestamp()-interval '1 second' where id=current_setting('qa.rtc')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;a jsonb;begin
 a:=public.beta_rtc_action(t,'end',c);if a->'call'->>'state'<>'ended' or a->'meter'->>'cost'<>'15' or a->>'meter_balance'<>'285' then raise exception 'Settlement mismatch %',a;end if;
 a:=public.beta_rtc_action(t,'end',c);if a->>'meter_balance'<>'285' then raise exception 'Duplicate settlement';end if;
 a:=public.beta_rtc_action(t,'request_paid');perform set_config('qa.next',a->'call'->>'id',true);
 a:=public.beta_rtc_action(t,'cancel',current_setting('qa.next')::uuid);if a->>'meter_balance'<>'285' or a->'meter'->>'cost'<>'0' then raise exception 'Cancel refund';end if;
 a:=public.beta_rtc_action(t,'request_paid');perform set_config('qa.shutdown',a->'call'->>'id',true);
end $$;
reset role;
update beta_internal.rtc_meter_release set enabled=false where singleton;
do $$ begin
 if not exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.rtc')::uuid and meter_seconds=30 and meter_charged=15 and meter_creator=4.50 and meter_platform=10.50 and offer_sdp is null and answer_sdp is null) then raise exception 'Split mismatch';end if;
 if not exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.shutdown')::uuid and state='cancelled' and meter_charged=0) or (select available_test_coins from beta_internal.rtc_meter_wallets where user_id=current_setting('qa.a')::uuid)<>285 then raise exception 'Gate refund';end if;
end $$;
update beta_internal.rtc_meter_release set enabled=true where singleton;
-- Simulate elapsed time exclusively in a rollback fixture. Exercise real cron function.
do $$ declare t uuid:=current_setting('qa.thread')::uuid; a uuid:=current_setting('qa.a')::uuid;b uuid:=current_setting('qa.b')::uuid;c uuid;stamp timestamptz:=clock_timestamp(); begin
 insert into beta_internal.rtc_sessions(thread_id,caller_id,callee_id,state,requested_at,accepted_at,meter_paid,caller_ready,callee_ready,caller_seen,callee_seen,caller_connected,callee_connected,meter_started_at,caller_media_seen,callee_media_seen)
 values(t,a,b,'accepted',stamp-interval '134 seconds',stamp-interval '130 seconds',true,true,true,stamp,stamp,true,true,stamp-interval '125 seconds',stamp-interval '1 second',stamp-interval '1 second') returning id into c;
 perform beta_internal.rtc_expire();
 if not exists(select 1 from beta_internal.rtc_sessions where id=c and state='expired' and meter_seconds=120 and meter_charged=60 and meter_creator=18 and meter_platform=42) then raise exception 'Cap or cron settlement wrong';end if;
 insert into beta_internal.rtc_sessions(thread_id,caller_id,callee_id,state,requested_at,accepted_at,meter_paid,caller_ready,callee_ready,caller_seen,callee_seen,caller_connected,callee_connected,meter_started_at,caller_media_seen,callee_media_seen)
 values(t,a,b,'accepted',stamp-interval '40 seconds',stamp-interval '37 seconds',true,true,true,stamp,stamp,true,true,stamp-interval '33 seconds',stamp,stamp-interval '13 seconds') returning id into c;
 perform beta_internal.rtc_expire();
 if not exists(select 1 from beta_internal.rtc_sessions where id=c and state='expired' and meter_seconds=20 and meter_charged=10) then raise exception 'Stale media timeout charged wrong';end if;
 insert into beta_internal.rtc_sessions(thread_id,caller_id,callee_id,state,requested_at,accepted_at,meter_paid,caller_ready,callee_ready,caller_seen,callee_seen)
 values(t,a,b,'accepted',stamp-interval '200 seconds',stamp-interval '190 seconds',true,false,false,stamp,stamp) returning id into c;
 perform beta_internal.rtc_expire();
 if not exists(select 1 from beta_internal.rtc_sessions where id=c and state='expired' and meter_seconds=0 and meter_charged=0) then raise exception 'No media charged';end if;
 if (select available_test_coins from beta_internal.rtc_meter_wallets where user_id=a)<>215 then raise exception 'Unexpected balance after expiry';end if;
 insert into beta_internal.rtc_sessions(thread_id,caller_id,callee_id,state,requested_at) values(t,a,b,'pending',stamp-interval '200 seconds') returning id into c;
 perform beta_internal.rtc_expire();
 if not exists(select 1 from beta_internal.rtc_sessions where id=c and state='expired' and not meter_paid and meter_charged=0) or (select available_test_coins from beta_internal.rtc_meter_wallets where user_id=a)<>215 then raise exception 'Free session regression';end if;
end $$;
rollback;
select 'PASS: gate, distinct consent, reserve, shared-media start, server metering, 70/30 split, idempotent refund, gate stop, automatic 120s cap, stale media, no-media/free expiry; rollback' as result;
