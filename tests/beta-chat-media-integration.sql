begin;
select set_config('qa.a',(select p.user_id::text from public.profiles p join beta_internal.chat_testers t on p.user_id=t.user_id where p.username='king1'),true);
select set_config('qa.b',(select p.user_id::text from public.profiles p join beta_internal.chat_testers t on p.user_id=t.user_id where p.username='king2'),true);
select set_config('qa.outside',(select p.user_id::text from public.profiles p join auth.users u on u.id=p.user_id join beta_internal.invites i on i.email=lower(u.email) where not i.active and not exists(select 1 from beta_internal.chat_testers t where t.user_id=p.user_id) limit 1),true);
do $$begin
 if nullif(current_setting('qa.a',true),'') is null or nullif(current_setting('qa.b',true),'') is null or nullif(current_setting('qa.outside',true),'') is null then raise exception 'Missing QA fixture';end if;
 if (select enabled from beta_internal.chat_media_release where singleton) then raise exception 'Media release already open';end if;
 if (select public from storage.buckets where id='beta-chat-media') then raise exception 'Public bucket';end if;
end$$;
-- Only synthetic QA sessions, rolled back with the transaction.
select set_config('qa.a_session',gen_random_uuid()::text,true);
select set_config('qa.b_session',gen_random_uuid()::text,true);
select set_config('qa.outside_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,aal) values
 (current_setting('qa.a_session')::uuid,current_setting('qa.a')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.b_session')::uuid,current_setting('qa.b')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.outside_session')::uuid,current_setting('qa.outside')::uuid,now(),now(),now()+interval '1 hour','aal1');
update beta_internal.chat_media_release set enabled=true where singleton;
update beta_internal.invites set active=true where email=(select lower(email) from auth.users where id=current_setting('qa.outside')::uuid);
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid; receiver uuid; state text;begin
 if not public.beta_chat_media_ready() then raise exception 'Tester A refused';end if;
 t:=public.beta_chat_request(current_setting('qa.b')::uuid);
 perform set_config('qa.thread',t::text,true);
 select th.recipient_id,th.state into receiver,state from public.beta_chat_threads th where th.id=t;
 if state='pending' then
  begin perform public.beta_chat_media_prepare(t,'image/png',20,null);raise exception 'Media allowed before accept';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claims',json_build_object('sub',receiver,'session_id',case when receiver=current_setting('qa.a')::uuid then current_setting('qa.a_session') else current_setting('qa.b_session') end,'role','authenticated','aal','aal1')::text,true);
  perform public.beta_chat_decide(t,true);
 elsif state<>'accepted' then raise exception 'QA thread not accepted or pending';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
end$$;
do $$ declare t uuid:=current_setting('qa.thread')::uuid; v jsonb; im jsonb; au jsonb; msg uuid;begin
 begin perform public.beta_chat_media_prepare(t,'video/mp4',24,null);raise exception 'Unpriced video allowed';exception when invalid_parameter_value then null;end;
 begin perform public.beta_chat_media_prepare(t,'image/png',15728641,null);raise exception 'Oversize image accepted';exception when invalid_parameter_value then null;end;
 begin perform public.beta_chat_media_prepare(t,'application/pdf',20,null);raise exception 'Unsupported type accepted';exception when invalid_parameter_value then null;end;
 begin perform public.beta_chat_media_prepare(t,'audio/mpeg',20,10);raise exception 'Priced audio accepted';exception when invalid_parameter_value then null;end;
 begin perform public.beta_chat_media_prepare(t,'video/mp4',20,9999);raise exception 'Invalid price accepted';exception when invalid_parameter_value then null;end;
 v:=public.beta_chat_media_prepare(t,'video/mp4',24,10);
 im:=public.beta_chat_media_prepare(t,'image/png',20,null);
 au:=public.beta_chat_media_prepare(t,'audio/mpeg',12,null);
 perform set_config('qa.video',v::text,true);perform set_config('qa.image',im::text,true);perform set_config('qa.audio',au::text,true);
 begin perform public.beta_chat_media_finish((v->>'id')::uuid);raise exception 'Missing object finalized';exception when invalid_parameter_value then null;end;
 begin insert into storage.objects(bucket_id,name,metadata) values('beta-chat-media','wrong/'||gen_random_uuid()::text,jsonb_build_object('size',24,'mimetype','video/mp4'));raise exception 'Unreserved upload allowed';exception when insufficient_privilege then null;end;
 -- Metadata-only SQL fixtures; rollback ensures no storage rows or actual files remain.
 insert into storage.objects(bucket_id,name,metadata) values('beta-chat-media',v->>'path',jsonb_build_object('size',24,'mimetype','video/mp4')),('beta-chat-media',im->>'path',jsonb_build_object('size',20,'mimetype','image/png')),('beta-chat-media',au->>'path',jsonb_build_object('size',12,'mimetype','audio/mpeg'));
 msg:=public.beta_chat_media_finish((v->>'id')::uuid);
 if public.beta_chat_media_finish((v->>'id')::uuid)<>msg then raise exception 'Double finalization';end if;
 perform public.beta_chat_media_finish((im->>'id')::uuid);perform public.beta_chat_media_finish((au->>'id')::uuid);
 if not exists(select 1 from storage.objects where bucket_id='beta-chat-media' and name=v->>'path') then raise exception 'Sender cannot read own object';end if;
 if not exists(select 1 from jsonb_array_elements(public.beta_chat_media_list(t)) x where x->>'id'=v->>'id' and x->>'path'=v->>'path') then raise exception 'Sender cannot read attachment';end if;
 begin perform public.beta_chat_media_unlock((v->>'id')::uuid);raise exception 'Sender paid own gift';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.b'),'session_id',current_setting('qa.b_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare t uuid:=current_setting('qa.thread')::uuid; v jsonb:=current_setting('qa.video')::jsonb; im jsonb:=current_setting('qa.image')::jsonb; au jsonb:=current_setting('qa.audio')::jsonb; before_balance integer; result jsonb; begin
 if exists(select 1 from storage.objects where bucket_id='beta-chat-media' and name=v->>'path') then raise exception 'Locked video leaked through Storage';end if;
 if exists(select 1 from jsonb_array_elements(public.beta_chat_media_list(t)) x where x->>'id'=v->>'id' and x->>'path' is not null) then raise exception 'Locked video path leaked';end if;
 if not exists(select 1 from storage.objects where bucket_id='beta-chat-media' and name=im->>'path') or not exists(select 1 from storage.objects where bucket_id='beta-chat-media' and name=au->>'path') then raise exception 'Free image/audio not readable';end if;
 before_balance:=(public.beta_chat_media_balance()->>'test_coins')::integer;
 result:=public.beta_chat_media_unlock((v->>'id')::uuid);
 if (result->>'test_coins')::integer<>before_balance-100 or (result->>'duplicate')::boolean then raise exception 'Incorrect debit';end if;
 result:=public.beta_chat_media_unlock((v->>'id')::uuid);
 if (result->>'test_coins')::integer<>before_balance-100 or not (result->>'duplicate')::boolean then raise exception 'Duplicate gift debit';end if;
 if not exists(select 1 from storage.objects where bucket_id='beta-chat-media' and name=v->>'path') then raise exception 'Unlocked video unavailable';end if;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.a'),'session_id',current_setting('qa.a_session'),'role','authenticated','aal','aal1')::text,true);
do $$begin if (public.beta_chat_media_balance()->>'earned_test_coins')::numeric<>30 then raise exception 'Creator share incorrect';end if;end$$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.outside'),'session_id',current_setting('qa.outside_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare v jsonb:=current_setting('qa.video')::jsonb;begin
 if public.beta_chat_media_ready() or exists(select 1 from storage.objects where bucket_id='beta-chat-media' and name=v->>'path') then raise exception 'Third account inherited media';end if;
 begin perform public.beta_chat_media_unlock((v->>'id')::uuid);raise exception 'Outsider unlocked';exception when insufficient_privilege then null;end;
 begin perform public.beta_chat_media_list(current_setting('qa.thread')::uuid);raise exception 'Outsider listed media';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$declare v jsonb:=current_setting('qa.video')::jsonb;begin
 if not exists(select 1 from beta_internal.chat_media_unlocks where attachment_id=(v->>'id')::uuid and coins=100 and creator_coins=30 and platform_coins=70) then raise exception 'Receipt share incorrect';end if;
end$$;
rollback;
select 'PASS: accepted chat, image/audio, paid video, exact private object RLS, one debit only, 30/70 receipt, unauthorized access denied; metadata fixtures rolled back' as result;
