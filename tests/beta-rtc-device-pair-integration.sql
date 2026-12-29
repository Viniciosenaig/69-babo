-- Beta only; fake signalling and source declarations, ALL changes rolled back.
begin;
select set_config('qa.thread',(select id::text from public.beta_chat_threads where state='accepted' and requester_id in(select user_id from beta_internal.chat_testers) and recipient_id in(select user_id from beta_internal.chat_testers) limit 1),true);
select set_config('qa.a',(select requester_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.b',(select recipient_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.sdp',E'v=0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\nm=video 9 UDP/TLS/RTP/SAVPF 96\na=fixture',true);
do $$ begin
 if (select enabled from beta_internal.rtc_pair_release where singleton) or exists(select 1 from beta_internal.rtc_sessions where state in('pending','accepted')) then raise exception 'Unsafe fixture';end if;
end $$;
-- Synthetic QA sessions only; the surrounding transaction rolls back every row.
select set_config('qa.a_session',gen_random_uuid()::text,true);
select set_config('qa.b_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,aal) values
 (current_setting('qa.a_session')::uuid,current_setting('qa.a')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.b_session')::uuid,current_setting('qa.b')::uuid,now(),now(),now()+interval '1 hour','aal1');
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 if public.beta_rtc_pair_available() then raise exception 'Gate should be closed';end if;
 begin perform public.beta_rtc_hardware_mark_ready(current_setting('qa.thread')::uuid,gen_random_uuid(),'camera_pair');raise exception 'Gate bypass';exception when insufficient_privilege then null;end;
 begin perform source from beta_internal.rtc_hardware_checks;raise exception 'Direct read';exception when insufficient_privilege then null;end;
end $$;
reset role;
update beta_internal.rtc_pair_release set enabled=true where singleton;
set local role authenticated;
do $$ declare t uuid:=current_setting('qa.thread')::uuid;a jsonb;c uuid;begin
 if not public.beta_rtc_pair_available() then raise exception 'Gate not open';end if;
 a:=public.beta_rtc_action(t,'request');c:=(a->'call'->>'id')::uuid;perform set_config('qa.call',c::text,true);
 begin perform public.beta_rtc_hardware_mark_ready(t,c,'camera_pair');raise exception 'Ready before accept';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'accept',current_setting('qa.call')::uuid) is not null;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.call')::uuid;begin
 perform public.beta_rtc_hardware_mark_ready(t,c,'camera_pair');perform public.beta_rtc_hardware_mark_ready(t,c,'camera_pair');
 begin perform public.beta_rtc_hardware_mark_ready(t,c,'sample');raise exception 'Source replaced';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.call')::uuid;begin
 begin perform public.beta_rtc_hardware_mark_ready(t,c,'sample');raise exception 'Mixed source not rejected';exception when invalid_parameter_value then null;end;
 if public.beta_rtc_action(t,'state')->'call'->>'my_ready'<>'false' then raise exception 'Rejected media nevertheless ready';end if;
 perform public.beta_rtc_hardware_mark_ready(t,c,'camera_pair');
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'offer',current_setting('qa.call')::uuid,current_setting('qa.sdp')) is not null;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'answer',current_setting('qa.call')::uuid,current_setting('qa.sdp')) is not null;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'ack',current_setting('qa.call')::uuid) is not null;
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'connected',current_setting('qa.call')::uuid) is not null;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'connected',current_setting('qa.call')::uuid) is not null;
reset role;
do $$ begin
 if (select count(*) from beta_internal.rtc_hardware_checks where rtc_id=current_setting('qa.call')::uuid and source='camera_pair')<>2 or not exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.call')::uuid and caller_connected and callee_connected and not meter_paid and meter_charged=0) then raise exception 'Mixed report wrong';end if;
end $$;
update beta_internal.rtc_hardware_release set enabled=false where singleton;
do $$ begin
 if not exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.call')::uuid and state='accepted') then raise exception 'Mixed gate incorrectly cancelled pair';end if;
end $$;
update beta_internal.rtc_pair_release set enabled=false where singleton;
do $$ begin
 if not exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.call')::uuid and state='cancelled' and offer_sdp is null and answer_sdp is null) then raise exception 'Gate did not end mixed test';end if;
end $$;
update beta_internal.rtc_pair_release set enabled=true where singleton;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
select set_config('qa.paid',public.beta_rtc_action(current_setting('qa.thread')::uuid,'request_paid')->'call'->>'id',true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_rtc_action(current_setting('qa.thread')::uuid,'accept_paid',current_setting('qa.paid')::uuid) is not null;
do $$ declare t uuid:=current_setting('qa.thread')::uuid;c uuid:=current_setting('qa.paid')::uuid;begin
 begin perform public.beta_rtc_hardware_mark_ready(t,c,'camera_pair');raise exception 'Paid hardware bypass';exception when insufficient_privilege then null;end;
 if public.beta_rtc_action(t,'state')->'call'->>'my_ready'<>'false' then raise exception 'Paid ready incorrectly marked';end if;
 perform public.beta_rtc_action(t,'end',c);
end $$;
reset role;
do $$ begin
 if exists(select 1 from beta_internal.rtc_hardware_checks where rtc_id=current_setting('qa.paid')::uuid) or not exists(select 1 from beta_internal.rtc_sessions where id=current_setting('qa.paid')::uuid and meter_charged=0) then raise exception 'Paid test contaminated';end if;
end $$;
rollback;
select 'PASS: disabled gate, explicit free readiness, two camera declarations, unlike mixed mode, immutable sources, gate cancellation and paid isolation; rolled back' as result;
