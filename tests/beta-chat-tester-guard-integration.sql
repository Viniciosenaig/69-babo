begin;
select set_config('qa.chat_a',(select p.user_id::text from public.profiles p join beta_internal.chat_testers t on t.user_id=p.user_id where p.username='king1'),true);
select set_config('qa.chat_b',(select p.user_id::text from public.profiles p join beta_internal.chat_testers t on t.user_id=p.user_id where p.username='king2'),true);
select set_config('qa.chat_outsider',(select p.user_id::text from public.profiles p join auth.users u on u.id=p.user_id join beta_internal.invites i on i.email=lower(u.email) where not i.active and u.email_confirmed_at is not null and not u.is_anonymous and not exists (select 1 from beta_internal.chat_testers t where t.user_id=p.user_id) limit 1),true);
do $$ begin
 if nullif(current_setting('qa.chat_a',true),'') is null or nullif(current_setting('qa.chat_b',true),'') is null or nullif(current_setting('qa.chat_outsider',true),'') is null then raise exception 'Required beta fixtures missing';end if;
 if (select enabled from beta_internal.chat_release where singleton) then raise exception 'Gate must remain closed outside the test transaction';end if;
end $$;
-- Disposable QA sessions: all rows roll back with the surrounding transaction.
select set_config('qa.chat_a_session',gen_random_uuid()::text,true);
select set_config('qa.chat_b_session',gen_random_uuid()::text,true);
select set_config('qa.chat_outsider_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,aal) values
 (current_setting('qa.chat_a_session')::uuid,current_setting('qa.chat_a')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.chat_b_session')::uuid,current_setting('qa.chat_b')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.chat_outsider_session')::uuid,current_setting('qa.chat_outsider')::uuid,now(),now(),now()+interval '1 hour','aal1');
update beta_internal.invites set active=true where email=(select lower(email) from auth.users where id=current_setting('qa.chat_outsider')::uuid);
update beta_internal.chat_release set enabled=true where singleton;
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.chat_a'),'session_id',current_setting('qa.chat_a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid;begin
 if not public.beta_chat_ready() then raise exception 'Tester A not ready'; end if;
 t:=public.beta_chat_request(current_setting('qa.chat_b')::uuid);
 perform set_config('qa.chat_thread',t::text,true);
 if public.beta_chat_request(current_setting('qa.chat_b')::uuid)<>t then raise exception 'Duplicate thread';end if;
 begin perform public.beta_chat_send(t,'Mensagem fictícia antes do aceite');raise exception 'Premature send';exception when insufficient_privilege then null;end;
 begin perform public.beta_chat_request(current_setting('qa.chat_outsider')::uuid);raise exception 'Unapproved peer admitted';exception when insufficient_privilege then null;end;
 begin perform public.beta_chat_decide(t,true);raise exception 'Requester can accept own invitation';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.chat_b'),'session_id',current_setting('qa.chat_b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 if not public.beta_chat_ready() then raise exception 'Tester B not ready';end if;
 perform public.beta_chat_decide(current_setting('qa.chat_thread')::uuid,true);
 if not exists(select 1 from public.beta_chat_threads where id=current_setting('qa.chat_thread')::uuid and state='accepted') then raise exception 'Invitation not accepted';end if;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.chat_a'),'session_id',current_setting('qa.chat_a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare m uuid;begin
 m:=public.beta_chat_send(current_setting('qa.chat_thread')::uuid,'Mensagem fictícia QA 1');
 perform set_config('qa.chat_msg',m::text,true);
 begin perform public.beta_chat_send(current_setting('qa.chat_thread')::uuid,'Resposta inválida',gen_random_uuid());raise exception 'Invalid reply accepted';exception when invalid_parameter_value then null;end;
 begin insert into public.beta_chat_messages(thread_id,sender_id,body) values(current_setting('qa.chat_thread')::uuid,current_setting('qa.chat_b')::uuid,'Tentativa de falsificação');raise exception 'Direct insert allowed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.chat_b'),'session_id',current_setting('qa.chat_b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 if not exists(select 1 from public.beta_chat_messages where id=current_setting('qa.chat_msg')::uuid and body='Mensagem fictícia QA 1') then raise exception 'Peer did not read accepted message';end if;
 perform public.beta_chat_send(current_setting('qa.chat_thread')::uuid,'Mensagem fictícia QA 2',current_setting('qa.chat_msg')::uuid);
 if (select count(*) from public.beta_chat_messages where thread_id=current_setting('qa.chat_thread')::uuid)<>2 then raise exception 'Reply not persisted';end if;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.chat_outsider'),'session_id',current_setting('qa.chat_outsider_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin
 if public.beta_chat_ready() then raise exception 'Third account entered closed chat';end if;
 if exists(select 1 from public.beta_chat_threads where id=current_setting('qa.chat_thread')::uuid) or exists(select 1 from public.beta_chat_messages where thread_id=current_setting('qa.chat_thread')::uuid) then raise exception 'Conversation leaked';end if;
 begin perform public.beta_chat_send(current_setting('qa.chat_thread')::uuid,'Tentativa fora da conversa');raise exception 'Third party sent message';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.chat_a'),'session_id',current_setting('qa.chat_a_session'),'role','authenticated','aal','aal1')::text,true);
insert into public.babo_blocks(blocked_id) values(current_setting('qa.chat_b')::uuid);
do $$ begin 
 if exists(select 1 from public.beta_chat_messages where thread_id=current_setting('qa.chat_thread')::uuid) then raise exception 'Blocked pair still reads chat';end if;
 begin perform public.beta_chat_send(current_setting('qa.chat_thread')::uuid,'Tentativa após bloqueio');raise exception 'Blocked pair can send';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.chat_b'),'session_id',current_setting('qa.chat_b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ begin if exists(select 1 from public.beta_chat_messages where thread_id=current_setting('qa.chat_thread')::uuid) then raise exception 'Other blocked party still reads chat';end if;end $$;
reset role;
rollback;
select 'PASS: restricted testers, invitation, exactly one thread, accept only by recipient, text and reply, RLS and block in both directions; all fixtures rolled back' as result;