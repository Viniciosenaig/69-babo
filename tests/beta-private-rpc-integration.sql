-- Run ONLY on isolated beta as postgres. Synthetic accounts and rows roll back.
begin;
do $test$
declare
 member_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); outsider_id uuid:=gen_random_uuid(); test_report_id uuid:=gen_random_uuid(); test_post_id uuid:=gen_random_uuid();
 member_email text:=member_id::text||'@example.invalid'; staff_email text:=staff_id::text||'@example.invalid';
 member_name text:='t_'||left(replace(member_id::text,'-',''),16); staff_name text:='t_'||left(replace(staff_id::text,'-',''),16);
 denied boolean;
begin
 if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('beta_status','beta_can_moderate','beta_profile_visible','beta_own_block_for','babo_decide_report') and not p.prosecdef)<>5 then raise exception 'RPC wrapper mismatch';end if;
 if has_schema_privilege('anon','beta_internal','usage') or has_function_privilege('anon','public.beta_status()','execute') or has_function_privilege('anon','public.babo_decide_report(uuid,text,text)','execute') then raise exception 'anonymous access';end if;
 if has_table_privilege('authenticated','beta_internal.invites','select,insert,update,delete') or has_table_privilege('authenticated','beta_internal.report_audit','select,insert,update,delete') then raise exception 'private table exposed';end if;
 insert into beta_internal.invites(email,moderator) values(member_email,false),(staff_email,true);
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,is_anonymous,role,aud)
 values(member_id,member_email,now(),'{"beta_age_confirmed":true,"beta_terms_version":"1"}',false,'authenticated','authenticated'),
 (staff_id,staff_email,now(),'{"beta_age_confirmed":true,"beta_terms_version":"1"}',false,'authenticated','authenticated');
 insert into public.profiles(user_id,username) values(member_id,member_name),(staff_id,staff_name);
 insert into public.creator_posts(id,creator_id,title,media_bucket,media_path,media_type) values(test_post_id,member_id,'Synthetic post','post-images',member_id::text||'/test.webp','image');
 insert into public.babo_reports(id,reporter_id,target_id,category,details) values(test_report_id,member_id,staff_id,'other','Synthetic rollback test');

 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider_id,'role','authenticated','aal','aal2')::text,true);
 execute 'set local role authenticated';
 if public.beta_status() is distinct from false or public.beta_can_moderate() is distinct from false or public.beta_profile_visible(member_id) is distinct from false or public.beta_own_block_for(member_name) is not null then raise exception 'outsider authorized';end if;
 denied:=false;
 begin perform public.babo_decide_report(test_report_id,'resolved','test denial'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'outsider moderation not denied';end if;
 execute 'reset role';

 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated','aal','aal2')::text,true);
 execute 'set local role authenticated';
 if public.beta_status() is distinct from true or public.beta_can_moderate() is distinct from false or not public.beta_profile_visible(staff_id) then raise exception 'member permissions wrong';end if;
 if not exists(select 1 from public.creator_posts where id=test_post_id) then raise exception 'owner cannot read own private publication';end if;
 denied:=false;
 begin perform public.babo_decide_report(test_report_id,'resolved','test denial'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'member moderation not denied';end if;
 insert into public.babo_blocks(blocked_id) values(staff_id);
 if public.beta_profile_visible(staff_id) is distinct from false or public.beta_own_block_for(staff_name) is distinct from staff_id then raise exception 'block check failed';end if;
 execute 'reset role';

 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 if public.beta_status() is distinct from true or public.beta_can_moderate() is distinct from false or public.beta_profile_visible(member_id) is distinct from false then raise exception 'staff AAL1/block wrong';end if;
 denied:=false;
 begin perform public.babo_decide_report(test_report_id,'resolved','test denial'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'staff AAL1 moderation not denied';end if;
 execute 'reset role';

 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','aal','aal2')::text,true);
 execute 'set local role authenticated';
 if public.beta_can_moderate() is distinct from true then raise exception 'staff AAL2 denied';end if;
 if exists(select 1 from public.creator_posts where id=test_post_id) then raise exception 'staff can read private publication';end if;
 perform public.babo_decide_report(test_report_id,'resolved','Synthetic test resolution');
 execute 'reset role';
 if not exists(select 1 from public.babo_reports r where r.id=test_report_id and r.status='resolved') or not exists(select 1 from beta_internal.report_audit a where a.report_id=test_report_id and a.decided_by=staff_id and a.new_status='resolved') then raise exception 'audit missing';end if;
end $test$;
rollback;
select 'PASS: isolated synthetic accounts, invite access, outsider denial, member denial, block both ways, MFA enforcement, moderation and audit; private post isolation; rolled back' as result;