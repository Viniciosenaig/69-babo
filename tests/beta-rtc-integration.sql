-- Run only in closed beta before first transport release. Signalling is synthetic, no media.
begin;
select set_config('qa.thread',(select id::text from public.beta_chat_threads where state='accepted' and requester_id in(select user_id from beta_internal.chat_testers) and recipient_id in(select user_id from beta_internal.chat_testers) limit 1),true);
select set_config('qa.a',(select requester_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.b',(select recipient_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.outside',(select p.user_id::text from public.profiles p join auth.users u on u.id=p.user_id join beta_internal.invites i on i.email=lower(u.email) where not i.active and not exists(select 1 from beta_internal.chat_testers t where t.user_id=p.user_id) limit 1),true);
select set_config('qa.offer',E'v=0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\nm=video 9 UDP/TLS/RTP/SAVPF 96\na=synthetic-offer',true);
select set_config('qa.answer',E'v=0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\nm=video 9 UDP/TLS/RTP/SAVPF 96\na=synthetic-answer',true);
do $$ begin
 if (select enabled from beta_internal.rtc_release where singleton) or exists(select 1 from beta_internal.rtc_sessions) then raise exception 'Already released';end if;
 if current_setting('qa.thread')='' or current_setting('qa.outside')='' then raise exception 'Fixture missing';end if;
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
 if public.beta_rtc_ready() then raise exception 'Gate open';end if;
 begin perform public.beta_rtc_action(current_setting('qa.thread')::uuid,'request');raise exception 'Closed gate bypass';exception when insufficient_privilege then null;end;
end $$;
reset role;
update beta_internal.rtc_release set enabled=true where singleton;
set local role authenticated;
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid; a jsonb;begin
 a:=public.beta_rtc_action(t,'request');c:=(a->'call'->>'id')::uuid;
 perform set_config('qa.rtc',c::text,true);
 if a->'call'->>'state'<>'pending' then raise exception 'Invite missing';end if;
 if public.beta_rtc_action(t,'request')->'call'->>'id'<>c::text then raise exception 'Duplicate invite';end if;
 begin perform public.beta_rtc_action(t,'accept',c);raise exception 'Caller accepted';exception when insufficient_privilege then null;end;
 begin perform public.beta_rtc_action(t,'ready',c);raise exception 'Ready before accept';exception when invalid_parameter_value then null;end;
 begin perform offer_sdp from beta_internal.rtc_sessions;raise exception 'Direct access';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.outside'),'session_id',current_setting('qa.outside_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 if public.beta_rtc_ready() then raise exception 'Unapproved tester allowed';end if;
 begin perform public.beta_rtc_action(current_setting('qa.thread')::uuid,'state');raise exception 'Unapproved tester saw call';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;begin
 if public.beta_rtc_action(t,'accept',c)->'call'->>'state'<>'accepted' then raise exception 'Accept failed';end if;
 perform public.beta_rtc_action(t,'ready',c);
 begin perform public.beta_rtc_action(t,'offer',c,current_setting('qa.offer'));raise exception 'Recipient offered';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;a jsonb;begin
 begin perform public.beta_rtc_action(t,'offer',c,current_setting('qa.offer'));raise exception 'Offer before caller ready';exception when insufficient_privilege then null;end;
 perform public.beta_rtc_action(t,'ready',c);
 begin perform public.beta_rtc_action(t,'offer',c,'not SDP');raise exception 'Invalid SDP';exception when invalid_parameter_value then null;end;
 a:=public.beta_rtc_action(t,'offer',c,current_setting('qa.offer'));
 if a->'call'->>'remote_sdp' is not null then raise exception 'Sender sees own SDP';end if;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;a jsonb;begin
 a:=public.beta_rtc_action(t,'state');
 if a->'call'->>'remote_sdp'<>current_setting('qa.offer') then raise exception 'Offer not received';end if;
 a:=public.beta_rtc_action(t,'answer',c,current_setting('qa.answer'));
 if a->'call'->>'remote_sdp' is not null then raise exception 'Offer retained after answer';end if;
 begin perform public.beta_rtc_action(t,'ack',c);raise exception 'Recipient acked caller answer';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;a jsonb;begin
 if public.beta_rtc_action(t,'state')->'call'->>'remote_sdp'<>current_setting('qa.answer') then raise exception 'Answer not received';end if;
 a:=public.beta_rtc_action(t,'ack',c);
 if a->'call'->>'remote_sdp' is not null then raise exception 'Answer retained';end if;
 perform public.beta_rtc_action(t,'connected',c);
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc')::uuid;a jsonb;begin
 a:=public.beta_rtc_action(t,'connected',c);
 if a->'call'->>'my_connected'<>'true' or a->'call'->>'peer_connected'<>'true' then raise exception 'Connection reports failed';end if;
 a:=public.beta_rtc_action(t,'end',c);
 if a->'call'->>'state'<>'ended' then raise exception 'End failed';end if;
 a:=public.beta_rtc_action(t,'request');perform set_config('qa.rtc2',a->'call'->>'id',true);
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc2')::uuid;begin
 perform public.beta_rtc_action(t,'accept',c);perform public.beta_rtc_action(t,'ready',c);
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.rtc2')::uuid;begin
 perform public.beta_rtc_action(t,'ready',c);perform public.beta_rtc_action(t,'offer',c,current_setting('qa.offer'));
end $$;
reset role;
update beta_internal.rtc_sessions set caller_seen=clock_timestamp()-interval '25 seconds' where id=current_setting('qa.rtc2')::uuid;
select beta_internal.rtc_expire();
do $$ begin
 if exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.rtc2')::uuid and (state<>'expired' or offer_sdp is not null or answer_sdp is not null)) then raise exception 'Timeout did not clear SDP';end if;
end $$;
set local role authenticated;
do $$ declare a jsonb; begin a:=public.beta_rtc_action(current_setting('qa.thread')::uuid,'request');perform set_config('qa.rtc3',a->'call'->>'id',true);end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin perform public.beta_rtc_action(current_setting('qa.thread')::uuid,'accept',current_setting('qa.rtc3')::uuid);end $$;
insert into public.babo_blocks(blocked_id) values(current_setting('qa.b')::uuid);
do $$ begin
 begin perform public.beta_rtc_action(current_setting('qa.thread')::uuid,'state');raise exception 'Blocked peer read';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.rtc3')::uuid and (state<>'cancelled' or offer_sdp is not null or answer_sdp is not null)) then raise exception 'Block did not erase';end if;
end $$;
rollback;
select 'PASS: closed gate, participants, explicit ready, caller offer and callee answer, SDP erasure, connected report, timeout, block; simulated data rolled back' as result;
