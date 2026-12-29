-- Extension to disposable identity fixture; does not create or access real media.
alter table public.creator_posts add column media_bucket text not null default 'post-images';
alter table public.creator_posts add column media_path text not null default 'fictional';
alter table public.creator_posts add column requested_visibility text not null default 'private';
alter table public.creator_posts add column status text not null default 'private';
create table storage.buckets(id text primary key,public boolean not null);
insert into storage.buckets values('post-images',false),('post-videos',false);
alter table storage.objects add column name text;
alter table storage.objects add column metadata jsonb;
alter table storage.objects add column version text;
alter table storage.objects add column owner_id text;
alter table storage.objects add column archived_at timestamptz;
alter table storage.objects add column is_delete_marker boolean not null default false;
create table public.babo_penalties(id uuid primary key default gen_random_uuid(),target_id uuid references auth.users,kind text,expires_at timestamptz);
create table public.babo_appeals(id uuid primary key default gen_random_uuid(),penalty_id uuid references public.babo_penalties,status text);
-- Three fictional participants: creator and co-participant verified, one age-only.
insert into public.babo_identity_cases(id,user_id,provider,provider_session_id,environment,provider_outcome,decision_scope,adult_confirmed,document_confirmed,liveness_confirmed,face_match_confirmed,registry_match_confirmed,holder_confirmed)
values ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','qa-only','fixture-creator','production','completed','identity',true,true,true,true,false,false),
('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','qa-only','fixture-participant','production','completed','identity',true,true,true,true,false,false),
('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004','qa-only','fixture-age-only','production','completed','age',true,false,false,false,true,true);
insert into auth.sessions(id,user_id,factor_id,aal,not_after) values ('30000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004',null,'aal1',now()+interval '30 minutes');
insert into public.creator_posts(id,creator_id,media_bucket,media_path,requested_visibility) values
('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','post-images','10000000-0000-4000-8000-000000000003/fixture.png','public_preview'),
('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','post-videos','10000000-0000-4000-8000-000000000003/fixture.mp4','gift_locked');
insert into storage.objects(id,bucket_id,name,version,owner_id) values
('60000000-0000-4000-8000-000000000001','post-images','10000000-0000-4000-8000-000000000003/fixture.png','v1','10000000-0000-4000-8000-000000000003'),
('60000000-0000-4000-8000-000000000002','post-videos','10000000-0000-4000-8000-000000000003/fixture.mp4','v1','10000000-0000-4000-8000-000000000003');

update storage.objects set metadata=case bucket_id when 'post-images' then '{"mimetype":"image/png","size":12}'::jsonb else '{"mimetype":"video/mp4","size":24}'::jsonb end;
