-- Beta only: a stale AAL2 claim is insufficient for moderation.
create or replace function beta_internal.beta_can_moderate()
returns boolean language sql stable security definer set search_path=''
as $$
 select public.beta_status()
   and coalesce((select auth.jwt()->>'aal')='aal2',false)
   and exists(
     select 1 from public.babo_staff_permissions
     where user_id=(select auth.uid()) and permission='reports.review'
   )
   and exists(
     select 1 from auth.sessions s
     join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
     where s.user_id=(select auth.uid())
       and s.id::text=(select auth.jwt()->>'session_id')
       and s.aal='aal2'
       and (s.not_after is null or s.not_after>now())
       and f.status='verified'
   )
$$;