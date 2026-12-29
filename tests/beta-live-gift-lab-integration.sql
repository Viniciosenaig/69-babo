-- Run on the isolated beta only. All test changes are rolled back.
begin;
select set_config('qa.host',(select id::text from auth.users where email='qa-author@example.test'),true);
select set_config('qa.guest',(select id::text from auth.users where email='qa-moderator@example.test'),true);
select set_config('qa.host_name',(select username from public.profiles where user_id=current_setting('qa.host')::uuid),true);
select set_config('qa.guest_name',(select username from public.profiles where user_id=current_setting('qa.guest')::uuid),true);
do $$begin
 if current_setting('qa.host',true) is null or current_setting('qa.guest',true) is null
 or nullif(current_setting('qa.host_name',true),'') is null or nullif(current_setting('qa.guest_name',true),'') is null
 or (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2
 or exists(select 1 from beta_internal.live_gift_lab_release where enabled)
 or exists(select 1 from beta_internal.live_gift_lab_testers)
 or exists(select 1 from beta_internal.live_gift_lab_rooms)
 then raise exception 'unexpected QA fixture or lab state';end if;
 if has_function_privilege('anon','public.beta_live_gift_lab(text,uuid,text,integer,uuid)','EXECUTE')
 or has_table_privilege('authenticated','beta_internal.live_gift_lab_events','SELECT')
 or has_table_privilege('authenticated','beta_internal.live_gift_lab_rooms','INSERT')
 or has_table_privilege('service_role','beta_internal.live_gift_lab_release','UPDATE') then raise exception 'unexpected privileges';end if;
end$$;
-- These are new synthetic session IDs, rolled back with the QA transaction.
select set_config('qa.host_session',gen_random_uuid()::text,true);
select set_config('qa.guest_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,aal) values
 (current_setting('qa.host_session')::uuid,current_setting('qa.host')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.guest_session')::uuid,current_setting('qa.guest')::uuid,now(),now(),now()+interval '1 hour','aal1');
update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
insert into beta_internal.live_gift_lab_testers(user_id) values(current_setting('qa.host')::uuid),(current_setting('qa.guest')::uuid);
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.host'),'session_id',current_setting('qa.host_session'),'role','authenticated','aal','aal1')::text,true);
do $$begin
 if public.beta_live_gift_lab('ready')->>'ready'<>'false' then raise exception 'closed gate';end if;
 begin perform public.beta_live_gift_lab('create',p_peer=>current_setting('qa.guest_name'));raise exception 'closed gate allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
update beta_internal.live_gift_lab_release set enabled=true;
set local role authenticated;
do $$begin
 if public.beta_live_gift_lab('ready')->>'ready'<>'true' then raise exception 'QA host not ready';end if;
 begin perform public.beta_live_gift_lab('create',p_peer=>current_setting('qa.host_name'));raise exception 'self room allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('qa.room',public.beta_live_gift_lab('create',p_peer=>current_setting('qa.guest_name'))->>'room_id',true);
do $$begin
 if public.beta_live_gift_lab('create',p_peer=>current_setting('qa.guest_name'))->>'room_id'<>current_setting('qa.room') then raise exception 'duplicate room';end if;
 begin perform public.beta_live_gift_lab('accept',current_setting('qa.room')::uuid);raise exception 'host accepted own invitation';exception when insufficient_privilege then null;end;
 begin perform public.beta_live_gift_lab('send',current_setting('qa.room')::uuid,p_gift=>10,p_operation=>gen_random_uuid());raise exception 'host self-gift';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.guest'),'session_id',current_setting('qa.guest_session'),'role','authenticated','aal','aal1')::text,true);
do $$begin
 if jsonb_array_length(public.beta_live_gift_lab('list')->'rooms')<>1 then raise exception 'guest cannot see invitation';end if;
 begin perform public.beta_live_gift_lab('send',current_setting('qa.room')::uuid,p_gift=>10,p_operation=>gen_random_uuid());raise exception 'gift before acceptance';exception when insufficient_privilege then null;end;
end$$;
select public.beta_live_gift_lab('accept',current_setting('qa.room')::uuid);
select set_config('qa.operation',gen_random_uuid()::text,true);
do $$declare room uuid:=current_setting('qa.room')::uuid; op uuid:=current_setting('qa.operation')::uuid; a jsonb;b jsonb;begin
 a:=public.beta_live_gift_lab('send',room,p_gift=>10,p_operation=>op);
 b:=public.beta_live_gift_lab('send',room,p_gift=>10,p_operation=>op);
 if a->>'accepted'<>'true' or a->>'duplicate'<>'false' or b->>'duplicate'<>'true' or a->>'event_id'<>b->>'event_id' then raise exception 'idempotency';end if;
 begin perform public.beta_live_gift_lab('send',room,p_gift=>7,p_operation=>op);raise exception 'operation reused with different gift';exception when sqlstate '22023' then null;end;
 begin perform public.beta_live_gift_lab('send',room,p_gift=>999,p_operation=>gen_random_uuid());raise exception 'unknown gift';exception when sqlstate '22023' then null;end;
 perform public.beta_live_gift_lab('send',room,p_gift=>7,p_operation=>gen_random_uuid());
 if jsonb_array_length(public.beta_live_gift_lab('details',room)->'events')<>2 then raise exception 'duplicate or missing event';end if;
 begin perform public.beta_live_gift_lab('end',room);raise exception 'guest ended as host';exception when insufficient_privilege then null;end;
end$$;
-- Nonmember identity cannot read or write, even given a valid room UUID.
select set_config('request.jwt.claims',json_build_object('sub',gen_random_uuid(),'role','authenticated','aal','aal1')::text,true);
do $$begin
 if public.beta_live_gift_lab('ready')->>'ready'<>'false' then raise exception 'nonmember ready';end if;
 begin perform public.beta_live_gift_lab('details',current_setting('qa.room')::uuid);raise exception 'nonmember read';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.host'),'session_id',current_setting('qa.host_session'),'role','authenticated','aal','aal1')::text,true);
do $$declare x jsonb;begin
 x:=public.beta_live_gift_lab('details',current_setting('qa.room')::uuid);
 if jsonb_array_length(x->'events')<>2 or x?'net_coins' then raise exception 'open room view';end if;
end$$;
select public.beta_live_gift_lab('end',current_setting('qa.room')::uuid);
do $$declare x jsonb;begin
 x:=public.beta_live_gift_lab('details',current_setting('qa.room')::uuid);
 if (x->>'net_coins')::numeric is distinct from 39::numeric or x?'events' then raise exception 'net summary';end if;
end$$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.guest'),'session_id',current_setting('qa.guest_session'),'role','authenticated','aal','aal1')::text,true);
do $$declare x jsonb;begin
 x:=public.beta_live_gift_lab('details',current_setting('qa.room')::uuid);
 if x?'net_coins' or x?'events' then raise exception 'guest saw net summary';end if;
 begin perform public.beta_live_gift_lab('send',current_setting('qa.room')::uuid,p_gift=>18,p_operation=>gen_random_uuid());raise exception 'new gift after close';exception when insufficient_privilege then null;end;
end$$;
-- Reversed roles, independent room: 500 test coins must produce 150, not 189.
select set_config('qa.second',public.beta_live_gift_lab('create',p_peer=>current_setting('qa.host_name'))->>'room_id',true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.host'),'session_id',current_setting('qa.host_session'),'role','authenticated','aal','aal1')::text,true);
select public.beta_live_gift_lab('accept',current_setting('qa.second')::uuid);
select public.beta_live_gift_lab('send',current_setting('qa.second')::uuid,p_gift=>18,p_operation=>gen_random_uuid());
select public.beta_live_gift_lab('leave',current_setting('qa.second')::uuid);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.guest'),'session_id',current_setting('qa.guest_session'),'role','authenticated','aal','aal1')::text,true);
do $$begin
 if (public.beta_live_gift_lab('details',current_setting('qa.second')::uuid)->>'net_coins')::numeric is distinct from 150::numeric then raise exception 'room separation';end if;
end$$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.host'),'session_id',current_setting('qa.host_session'),'role','authenticated','aal','aal1')::text,true);
insert into public.babo_blocks(blocked_id) values(current_setting('qa.guest')::uuid);
do $$begin
 if jsonb_array_length(public.beta_live_gift_lab('list')->'rooms')<>0 then raise exception 'blocked rooms visible';end if;
 begin perform public.beta_live_gift_lab('details',current_setting('qa.second')::uuid);raise exception 'blocked room read';exception when insufficient_privilege then null;end;
end$$;
-- A signed claim alone must not authorize a retired or foreign session.
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.host'),'session_id',current_setting('qa.guest_session'),'role','authenticated')::text,true);
do $$begin
 if public.beta_live_gift_lab('ready')->>'ready'<>'false' then raise exception 'foreign session authorized';end if;
 begin perform public.beta_live_gift_lab('list');raise exception 'foreign session read';exception when insufficient_privilege then null;end;
end$$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id=current_setting('qa.host_session')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.host'),'session_id',current_setting('qa.host_session'),'role','authenticated')::text,true);
do $$begin
 if public.beta_live_gift_lab('ready')->>'ready'<>'false' then raise exception 'expired session authorized';end if;
 begin perform public.beta_live_gift_lab('create',p_peer=>current_setting('qa.guest_name'));raise exception 'expired session created room';exception when insufficient_privilege then null;end;
end$$;
reset role;
delete from auth.sessions where id=current_setting('qa.host_session')::uuid;
set local role authenticated;
do $$begin
 if public.beta_live_gift_lab('ready')->>'ready'<>'false' then raise exception 'revoked session authorized';end if;
 begin perform public.beta_live_gift_lab('list');raise exception 'revoked session read';exception when insufficient_privilege then null;end;
end$$;
reset role;
update beta_internal.invites set active=false where email='qa-moderator@example.test';
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.guest'),'session_id',current_setting('qa.guest_session'),'role','authenticated','aal','aal1')::text,true);
do $$begin
 if public.beta_live_gift_lab('ready')->>'ready'<>'false' then raise exception 'tester revocation ignored';end if;
end$$;
reset role;
rollback;
select 'PASS: two QA identities, consent, idempotency, role, block, revocation, room isolation session expiry, revocation and final net' as result;
