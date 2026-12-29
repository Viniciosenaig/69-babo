-- Executar apenas no Supabase BETA isolado, com as fixtures QA já existentes.
-- Não cria arquivos reais, não usa contas pessoais, não libera chat.
begin;
select set_config('qa.author',(select id::text from auth.users where email='qa-author@example.test'),true);
select set_config('qa.reader',(select id::text from auth.users where email='qa-moderator@example.test'),true);
do $$begin
 if nullif(current_setting('qa.author',true),'') is null or nullif(current_setting('qa.reader',true),'') is null then raise exception 'Fixtures QA ausentes'; end if;
 if (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2 then raise exception 'Fixtures devem estar inativas antes do teste'; end if;
end$$;
update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
-- New private-account policies require actual, unexpired session rows.
select set_config('qa.author_session',gen_random_uuid()::text,true);
select set_config('qa.reader_session',gen_random_uuid()::text,true);
insert into auth.sessions(id,user_id,aal,created_at,updated_at,not_after) values
 (current_setting('qa.author_session')::uuid,current_setting('qa.author')::uuid,'aal1',now(),now(),now()+interval '5 minutes'),
 (current_setting('qa.reader_session')::uuid,current_setting('qa.reader')::uuid,'aal1',now(),now(),now()+interval '5 minutes');
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.author'),'role','authenticated','aal','aal1','session_id',current_setting('qa.author_session'))::text,true);
insert into public.creator_posts(creator_id,title,description,media_bucket,media_path,media_type)
values(auth.uid(),'QA isolamento','Registro temporário de teste','post-images',auth.uid()::text||'/qa-isolation-'||gen_random_uuid()::text||'.png','image');
do $$begin
 if not exists(select 1 from public.creator_posts where title='QA isolamento' and creator_id=auth.uid()) then raise exception 'Autor nao leu proprio post'; end if;
 if not exists(select 1 from public.profiles where user_id=current_setting('qa.reader')::uuid) then raise exception 'Perfil QA indisponivel antes de bloquear'; end if;
end$$;
insert into public.babo_blocks(blocked_id) values(current_setting('qa.reader')::uuid);
do $$begin
 if exists(select 1 from public.profiles where user_id=current_setting('qa.reader')::uuid) then raise exception 'Bloqueio nao ocultou perfil ao autor'; end if;
end$$;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('qa.reader'),'role','authenticated','aal','aal1','session_id',current_setting('qa.reader_session'))::text,true);
do $$begin
 if not beta_internal.beta_status() then raise exception 'Conta QA sem acesso'; end if;
 if exists(select 1 from public.creator_posts where creator_id=current_setting('qa.author')::uuid) then raise exception 'Vazamento de post privado'; end if;
 if exists(select 1 from public.profiles where user_id=current_setting('qa.author')::uuid) then raise exception 'Bloqueio nao ocultou perfil ao destinatario'; end if;
 if exists(select 1 from storage.objects where split_part(name,'/',1)<>auth.uid()::text) then raise exception 'Vazamento de objeto privado'; end if;
 if exists(select 1 from public.babo_reports where reporter_id<>auth.uid()) then raise exception 'AAL1 leu denuncia de terceiros'; end if;
 if exists(select 1 from public.beta_chat_threads) then raise exception 'Chat fechado retornou conversas'; end if;
 begin
   insert into public.creator_posts(creator_id,title,description,media_bucket,media_path,media_type)
   values(current_setting('qa.author')::uuid,'QA invasao','','post-images',current_setting('qa.author')||'/qa-denied.png','image');
   raise exception 'Insercao em nome de outro usuario permitida';
 exception when insufficient_privilege then null;
 end;
end$$;
reset role;
rollback;
select 'PASS: post proprio, isolamento, bloqueio bilateral, storage, denuncias, chat fechado e insercao indevida negada' as result;

