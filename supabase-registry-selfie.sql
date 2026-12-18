begin;
alter table public.babo_identity_cases alter column access_status set expression as (
 case
   when environment<>'production' then 'test_only'
   when provider_outcome in ('expired','revoked') then 'expired'
   when adult_confirmed is false or provider_outcome='denied' or review_action='deny' then 'denied'
   when review_action='retry' or provider_outcome='retry' then 'retry_required'
   when provider_outcome='pending' then 'pending'
   when provider_outcome='completed' and decision_scope='age' and adult_confirmed is true and registry_match_confirmed is true and holder_confirmed is true then 'age_verified'
   when provider_outcome='completed' and decision_scope='identity' and adult_confirmed is true and (document_confirmed is true or (registry_match_confirmed is true and holder_confirmed is true)) and liveness_confirmed is true and face_match_confirmed is true then 'verified'
   else 'review_required'
 end
);
commit;