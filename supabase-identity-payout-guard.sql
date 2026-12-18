begin;
create function babo_internal.require_creator_identity_for_payout() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' or (new.status in ('approved','processing') and new.status is distinct from old.status) then
  if not exists(select 1 from public.babo_identity_cases c where c.user_id=new.creator_id and c.environment='production' and c.decision_scope='identity' and c.access_status='verified') then
   raise exception 'creator identity verification required' using errcode='42501';
  end if;
 end if;
 return new;
end $$;
revoke all on function babo_internal.require_creator_identity_for_payout() from public,anon,authenticated;
create trigger aaa_babo_require_creator_identity_payout before insert or update on public.bab_payouts for each row execute function babo_internal.require_creator_identity_for_payout();
commit;