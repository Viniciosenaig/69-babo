-- 69 BABO principal only: hold the legacy messaging API while the UI is a preview.
-- Preserve all existing messages, reads, downloads and user-owned deletion rules.
create policy babo_chat_release_hold_insert on public.babo_messages as restrictive for insert to anon,authenticated with check(false);
create policy babo_chat_release_hold_update on public.babo_messages as restrictive for update to anon,authenticated using(false) with check(false);
create policy babo_chat_attachment_release_hold_insert on public.babo_message_attachments as restrictive for insert to anon,authenticated with check(false);
create policy babo_chat_attachment_release_hold_update on public.babo_message_attachments as restrictive for update to anon,authenticated using(false) with check(false);
create policy babo_chat_storage_release_hold_insert on storage.objects as restrictive for insert to anon,authenticated with check(bucket_id not in ('chat-images','chat-videos','chat-audio'));
create policy babo_chat_storage_release_hold_update on storage.objects as restrictive for update to anon,authenticated using(bucket_id not in ('chat-images','chat-videos','chat-audio')) with check(bucket_id not in ('chat-images','chat-videos','chat-audio'));
-- Never remove these holds until authenticated message consent, independent age checks,
-- privacy/moderation and device integration have passed release review.
