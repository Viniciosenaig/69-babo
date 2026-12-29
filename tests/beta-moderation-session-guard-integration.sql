begin;
do $$
declare moderator_id uuid; ordinary_id uuid; fid uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();rid uuid:=gen_random_uuid();
begin
 select u.id into strict moderator_id from auth.users u where lower(u.email)='qa-moderator@example.test';
 select u.id into strict ordinary_id from auth.users u where lower(u.email)='qa-author@example.test';
 update beta_internal.invites set active=true where email in ('qa-moderator@example.test','qa-author@example.test');
 insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at) values(fid,moderator_id,'totp','verified',now(),now());
 insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at,not_after) values(sid,moderator_id,fid,'aal2',now(),now(),now()+interval '5 minutes');
 insert into public.babo_reports(id,reporter_id,target_id,category,details,status) values(rid,ordinary_id,moderator_id,'other','Teste sintético sessão MFA','pending');
 perform set_config('test.moderator',moderator_id::text,true);perform set_config('test.ordinary',ordinary_id::text,true);perform set_config('test.factor',fid::text,true);perform set_config('test.session',sid::text,true);perform set_config('test.report',rid::text,true);
end $$;
set local role authenticated;
do $$
declare m text:=current_setting('test.moderator'); o text:=current_setting('test.ordinary'); s text:=current_setting('test.session'); r uuid:=current_setting('test.report')::uuid;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated','aal','aal2')::text,true);
 if public.beta_can_moderate() then raise exception 'missing session accepted';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated','aal','aal2','session_id','invalid')::text,true);
 if public.beta_can_moderate() then raise exception 'invalid session accepted';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated','aal','aal2','session_id',s)::text,true);
 if public.beta_can_moderate() then raise exception 'other account accepted';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated','aal','aal1','session_id',s)::text,true);
 if public.beta_can_moderate() then raise exception 'aal1 accepted';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated','aal','aal2','session_id',s)::text,true);
 if not public.beta_can_moderate() then raise exception 'valid session denied';end if;
 if not exists(select 1 from public.babo_reports where id=r) then raise exception 'valid moderation read denied';end if;
end $$;
reset role;
update auth.mfa_factors set status='unverified' where id=current_setting('test.factor')::uuid;
set local role authenticated;
do $$ begin
 if public.beta_can_moderate() then raise exception 'revoked factor allowed';end if;
 if exists(select 1 from public.babo_reports where id=current_setting('test.report')::uuid) then raise exception 'revoked factor can read';end if;
 begin perform public.babo_decide_report(current_setting('test.report')::uuid,'resolved','Teste sintético');raise exception 'revoked factor can decide';exception when insufficient_privilege then null; end;
end $$;
reset role;
update auth.mfa_factors set status='verified' where id=current_setting('test.factor')::uuid;
update auth.sessions set not_after=now()-interval '1 second' where id=current_setting('test.session')::uuid;
set local role authenticated;
do $$ begin if public.beta_can_moderate() then raise exception 'expired session accepted';end if;end $$;
reset role;
delete from auth.sessions where id=current_setting('test.session')::uuid;
set local role authenticated;
do $$ begin if public.beta_can_moderate() then raise exception 'deleted session accepted';end if;end $$;
reset role;
select 'PASS: valid session; missing, invalid, other account, AAL1, revoked factor, expired/deleted session denied' as verification;
rollback;