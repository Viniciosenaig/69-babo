-- Only on isolated beta; synthetic fixtures and release flag rolled back.
begin;
do $test$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 ea text:=a::text||'@example.invalid'; eb text:=b::text||'@example.invalid'; ec text:=c::text||'@example.invalid';
 t uuid; t2 uuid; m uuid; reply uuid; denied boolean;
begin
 if has_table_privilege('anon','public.beta_chat_messages','select') or has_table_privilege('authenticated','public.beta_chat_messages','insert,update,delete') or has_table_privilege('authenticated','public.beta_chat_threads','insert,update,delete') then raise exception 'unexpected direct permissions';end if;
 insert into beta_internal.invites(email,moderator) values(ea,false),(eb,false),(ec,true);
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,is_anonymous,role,aud)
 values(a,ea,now(),'{"beta_age_confirmed":true,"beta_terms_version":"1"}',false,'authenticated','authenticated'),
 (b,eb,now(),'{"beta_age_confirmed":true,"beta_terms_version":"1"}',false,'authenticated','authenticated'),
 (c,ec,now(),'{"beta_age_confirmed":true,"beta_terms_version":"1"}',false,'authenticated','authenticated');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 denied:=false;begin perform public.beta_chat_request(b);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'release hold failed';end if;
 execute 'reset role';
 update beta_internal.chat_release set enabled=true where singleton;
 execute 'set local role authenticated';
 t:=public.beta_chat_request(b);if public.beta_chat_request(b)<>t then raise exception 'duplicate conversation';end if;
 denied:=false;begin perform public.beta_chat_send(t,'before accept');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'send before accept';end if;
 denied:=false;begin perform public.beta_chat_decide(t,true);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'requester self approval';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 perform public.beta_chat_decide(t,true);
 m:=public.beta_chat_send(t,'Synthetic message');
 if not exists(select 1 from public.beta_chat_messages where id=m and sender_id=b) then raise exception 'sender cannot read';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 if not exists(select 1 from public.beta_chat_messages where id=m) then raise exception 'recipient cannot read';end if;
 reply:=public.beta_chat_send(t,'Synthetic reply',m);
 if not exists(select 1 from public.beta_chat_messages where id=reply and reply_to=m and sender_id=a) then raise exception 'reply not saved';end if;
 t2:=public.beta_chat_request(c);
 execute 'reset role';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','aal','aal2')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.beta_chat_threads where id=t) or exists(select 1 from public.beta_chat_messages where id=m) then raise exception 'third party/administrator read';end if;
 denied:=false;begin perform public.beta_chat_send(t,'unauthorized');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'third party send';end if;
 perform public.beta_chat_decide(t2,true);
 denied:=false;begin perform public.beta_chat_send(t2,'cross-thread reply',m);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'cross conversation reply';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 insert into public.babo_blocks(blocked_id) values(a);
 denied:=false;begin perform public.beta_chat_send(t,'blocked');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'block sender failed';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 denied:=false;begin perform public.beta_chat_send(t,'blocked');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'block receiver failed';end if;
 execute 'reset role';
end $test$;
rollback;
select 'PASS: disabled by default; no direct writes; consent required; recipient-only accept; duplicate avoided; participant-only read/write; replies scoped; block bilateral; all reverted' as result;