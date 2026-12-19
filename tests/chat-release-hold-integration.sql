-- principal only. All writes rolled back; no messages sent.
begin;
do $test$
declare a uuid; b uuid; fixture uuid:=gen_random_uuid(); denied boolean;
begin
 select id into a from auth.users where email_confirmed_at is not null and not is_anonymous order by id limit 1;
 select id into b from auth.users where email_confirmed_at is not null and not is_anonymous and id<>a order by id limit 1;
 if a is null or b is null then raise exception 'Two confirmed accounts required for rollback test';end if;
 if (select count(*) from pg_policies where policyname in ('babo_chat_release_hold_insert','babo_chat_release_hold_update','babo_chat_attachment_release_hold_insert','babo_chat_attachment_release_hold_update','babo_chat_storage_release_hold_insert','babo_chat_storage_release_hold_update') and permissive='RESTRICTIVE')<>6 then raise exception 'Missing restrictive hold';end if;
 insert into public.babo_messages(id,sender_id,recipient_id,body) values(fixture,a,b,'Synthetic rollback hold test');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 if not exists(select 1 from public.babo_messages where id=fixture) then raise exception 'Existing message access not preserved';end if;
 denied:=false;begin insert into public.babo_messages(recipient_id,body) values(b,'Synthetic test');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Legacy send allowed';end if;
 denied:=false;begin insert into public.babo_message_attachments(message_id,bucket_id,object_path) values(fixture,'chat-images',a::text||'/'||fixture::text);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Legacy attachment allowed';end if;
 execute 'reset role';
end $test$;
rollback;
select 'PASS: six restrictive policies; existing participant read preserved; new text and attachment denied; rollback' as result;