-- Private paid-video offer validation. No payment, media access, upload or delivery.
create table babo_internal.official_chat_media_release(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into babo_internal.official_chat_media_release(singleton,enabled) values(true,false);
alter table babo_internal.official_chat_media_release enable row level security;
revoke all on babo_internal.official_chat_media_release from public,anon,authenticated;

-- No legacy chat media downloads or signed-url issuance to clients while media is unimplemented.
-- Existing protected post/other buckets are unaffected.
create policy babo_chat_media_closed_read on storage.objects as restrictive
 for select to anon,authenticated
 using (bucket_id not in ('chat-images','chat-videos','chat-audio'));

-- Internal eligibility/price predicate only. Not a financial receipt or authorization to deliver media.
-- Future transaction orchestration must recheck consent, content rights, price and actual payment.
create function babo_internal.official_chat_video_offer_valid(p_thread uuid,p_price_coins integer)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from babo_internal.official_chat_media_release where singleton),false)
 and babo_internal.official_chat_ready()
 and coalesce(p_price_coins>0,false)
 and exists (
   select 1 from public.babo_chat_threads t
   join public.babo_identity_cases i on i.user_id=auth.uid()
   join public.babo_creator_levels l on l.user_id=auth.uid()
   join public.babo_content_price_levels p on p.id=l.level_id
   where t.id=p_thread and t.state='accepted' and t.accepted_at is not null
   and auth.uid() in (t.requester_id,t.recipient_id)
   and i.environment='production' and i.access_status='verified'
   and p_price_coins between p.minimum_coins and p.video_max
   and babo_internal.official_chat_eligible(case when t.requester_id=auth.uid() then t.recipient_id else t.requester_id end)
   and babo_internal.can_send_message(case when t.requester_id=auth.uid() then t.recipient_id else t.requester_id end)
 )
$$;
revoke all on function babo_internal.official_chat_video_offer_valid(uuid,integer) from public,anon,authenticated;
-- No public RPC, offer table or receipt. All legacy write holds remain active.
