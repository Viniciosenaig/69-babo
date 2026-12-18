begin;
grant insert(target_id,category,details) on public.babo_reports to authenticated;
create policy report_nonanonymous_submit on public.babo_reports as restrictive for insert to authenticated with check (coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create index if not exists babo_reports_reporter_created_idx on public.babo_reports(reporter_id,created_at desc);
create function babo_internal.limit_report_submissions() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or new.reporter_id<>auth.uid() then raise exception 'invalid reporter' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.reporter_id::text, 69));
 if (select count(*) from public.babo_reports where reporter_id=new.reporter_id and created_at>now()-interval '1 hour')>=20 then
 raise exception 'report rate limit' using errcode='P0001';
 end if;
 return new;
end $$;
revoke all on function babo_internal.limit_report_submissions() from public,anon,authenticated;
create trigger babo_limit_report_submissions before insert on public.babo_reports for each row execute function babo_internal.limit_report_submissions();
commit;