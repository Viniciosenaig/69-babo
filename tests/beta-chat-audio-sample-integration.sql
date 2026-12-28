-- TESTE DE METADADOS EM TRANSAÇÃO COM ROLLBACK; somente projeto beta e conversa aceita já existente. Não representa upload físico.
begin;
select set_config('qa.thread',(select id::text from public.beta_chat_threads where state='accepted' and requester_id in(select user_id from beta_internal.chat_testers) and recipient_id in(select user_id from beta_internal.chat_testers) limit 1),true);
select set_config('qa.sender',(select requester_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
select set_config('qa.receiver',(select recipient_id::text from public.beta_chat_threads where id=current_setting('qa.thread')::uuid),true);
-- Only synthetic QA sessions; rollback leaves no sessions or metadata.
select set_config('qa.sender_session',gen_random_uuid()::text,true);
select set_config('qa.receiver_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,aal) values
 (current_setting('qa.sender_session')::uuid,current_setting('qa.sender')::uuid,now(),now(),now()+interval '1 hour','aal1'),
 (current_setting('qa.receiver_session')::uuid,current_setting('qa.receiver')::uuid,now(),now(),now()+interval '1 hour','aal1');
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.sender'),'session_id',current_setting('qa.sender_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare a jsonb; before_balance jsonb; msg uuid; begin
if not public.beta_chat_media_ready() then raise exception 'media closed';end if;
before_balance:=public.beta_chat_media_balance();
a:=public.beta_chat_media_prepare(current_setting('qa.thread')::uuid,'audio/wav',32044,null);
perform set_config('qa.audio',a::text,true);
insert into storage.objects(bucket_id,name,metadata) values('beta-chat-media',a->>'path',jsonb_build_object('size',32044,'mimetype','audio/wav'));
msg:=public.beta_chat_media_finish((a->>'id')::uuid);
if msg is null then raise exception 'no message';end if;
if before_balance<>public.beta_chat_media_balance() then raise exception 'sender balance changed';end if;
end $$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.receiver'),'session_id',current_setting('qa.receiver_session'),'role','authenticated','aal','aal1')::text,true);
do $$ declare a jsonb:=current_setting('qa.audio')::jsonb; balance_before jsonb; begin
balance_before:=public.beta_chat_media_balance();
if not exists(select 1 from storage.objects where bucket_id='beta-chat-media' and name=a->>'path') then raise exception 'receiver audio inaccessible';end if;
if not exists(select 1 from jsonb_array_elements(public.beta_chat_media_list(current_setting('qa.thread')::uuid)) i where i->>'id'=a->>'id' and i->>'kind'='audio' and i->>'unlocked'='true' and i->>'path'=a->>'path') then raise exception 'audio not immediately unlocked';end if;
if balance_before<>public.beta_chat_media_balance() then raise exception 'receiver balance changed';end if;
end $$;
rollback;
select 'PASS: audio/wav 32044 bytes, accepted chat, accessible immediately to recipient, balances unchanged, test rows rolled back' as result;
