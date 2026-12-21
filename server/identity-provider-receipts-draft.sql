-- DRAFT ONLY: isolated PostgreSQL rehearsal. Never run against the official project.
-- The enclosing transaction is rolled back; no roles, API grants or live data.
begin;
create schema babo_identity_intake_draft;
revoke all on schema babo_identity_intake_draft from public, anon, authenticated, service_role;
create table babo_identity_intake_draft.attempts (
 case_id uuid primary key,
 user_id uuid not null,
 provider text not null check (provider ~ '^[a-z0-9_-]{1,40}$'),
 environment text not null check (environment = 'sandbox'),
 provider_session_id text not null check (provider_session_id ~ '^[A-Za-z0-9_-]{8,150}$'),
 subject_ref text not null check (subject_ref ~ '^[A-Za-z0-9_-]{8,150}$'),
 flow_version text not null check (flow_version ~ '^[A-Za-z0-9_-]{8,150}$'),
 decision_scope text not null check (decision_scope in ('age','identity')),
 created_at bigint not null check (created_at between 0 and 9007199254740991),
 superseded_at bigint,
 revision bigint check (revision between 1 and 9007199254740991),
 observed_at bigint,
 valid_until bigint,
 provider_outcome text check (provider_outcome in ('pending','completed','in_review','retry','denied','expired','revoked')),
 review_action text check (review_action in ('retry','deny')),
 adult_confirmed boolean,
 registry_match_confirmed boolean,
 holder_confirmed boolean,
 document_confirmed boolean,
 liveness_confirmed boolean,
 face_match_confirmed boolean,
 unique (provider, environment, provider_session_id),
 unique (case_id, provider, environment),
 check (superseded_at is null or superseded_at >= created_at),
 check ((revision is null and observed_at is null and provider_outcome is null) or
        (revision is not null and observed_at is not null and provider_outcome is not null and observed_at >= created_at)),
 check (valid_until is null or (observed_at is not null and valid_until > observed_at and valid_until <= 9007199254740991))
);
create unique index identity_attempt_current_once
 on babo_identity_intake_draft.attempts(user_id,environment) where superseded_at is null;
create table babo_identity_intake_draft.event_receipts (
 provider text not null,
 environment text not null check(environment='sandbox'),
 event_id text not null check (event_id ~ '^[A-Za-z0-9_-]{8,150}$'),
 case_id uuid not null,
 revision bigint not null check (revision between 1 and 9007199254740991),
 received_at timestamptz not null default clock_timestamp(),
 primary key (provider,environment,event_id),
 foreign key (case_id,provider,environment)
  references babo_identity_intake_draft.attempts(case_id,provider,environment)
);
alter table babo_identity_intake_draft.attempts enable row level security;
alter table babo_identity_intake_draft.attempts force row level security;
alter table babo_identity_intake_draft.event_receipts enable row level security;
alter table babo_identity_intake_draft.event_receipts force row level security;
revoke all on all tables in schema babo_identity_intake_draft from public, anon, authenticated, service_role;

-- Invoker only, no public execution. The beta test executes as the database operator,
-- never as a website account. A future production writer needs its own reviewed least-privilege role.
create function babo_identity_intake_draft.register_attempt(
 p_case uuid,p_user uuid,p_provider text,p_environment text,p_session text,p_subject text,p_flow text,p_scope text
) returns text language plpgsql security invoker set search_path='' as $$
declare at_ms bigint := floor(extract(epoch from clock_timestamp())*1000)::bigint;
 existing babo_identity_intake_draft.attempts%rowtype;
begin
 if p_case is null or p_user is null or p_environment is distinct from 'sandbox'
  or p_provider is null or p_provider !~ '^[a-z0-9_-]{1,40}$'
  or p_session is null or p_session !~ '^[A-Za-z0-9_-]{8,150}$'
  or p_subject is null or p_subject !~ '^[A-Za-z0-9_-]{8,150}$'
  or p_flow is null or p_flow !~ '^[A-Za-z0-9_-]{8,150}$'
  or p_scope is null or p_scope not in ('age','identity') then return 'conflict'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text||':'||p_environment,0));
 at_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 select * into existing from babo_identity_intake_draft.attempts where case_id=p_case for update;
 if found then
  if existing.user_id=p_user and existing.provider=p_provider and existing.environment=p_environment
   and existing.provider_session_id=p_session and existing.subject_ref=p_subject and existing.flow_version=p_flow
   and existing.decision_scope=p_scope and existing.superseded_at is null then return 'duplicate'; end if;
  return 'conflict';
 end if;
 if exists(select 1 from babo_identity_intake_draft.attempts where provider=p_provider and environment=p_environment and provider_session_id=p_session) then return 'conflict'; end if;
 -- Subtransaction: a uniqueness failure must not supersede the current attempt.
 begin
  update babo_identity_intake_draft.attempts set superseded_at=at_ms
   where user_id=p_user and environment=p_environment and superseded_at is null;
  insert into babo_identity_intake_draft.attempts(case_id,user_id,provider,environment,provider_session_id,subject_ref,flow_version,decision_scope,created_at)
   values(p_case,p_user,p_provider,p_environment,p_session,p_subject,p_flow,p_scope,at_ms);
 exception when unique_violation then return 'conflict';
 end;
 return 'applied';
end $$;
create function babo_identity_intake_draft.record_decision(
 p_event text,p_case uuid,p_user uuid,p_provider text,p_environment text,p_session text,p_subject text,p_flow text,p_scope text,
 p_revision bigint,p_observed bigint,p_valid bigint,p_outcome text,p_adult boolean,p_registry boolean,p_holder boolean,p_document boolean,p_liveness boolean,p_face boolean
) returns text language plpgsql security invoker set search_path='' as $$
declare a babo_identity_intake_draft.attempts%rowtype;
 e babo_identity_intake_draft.event_receipts%rowtype;
 at_ms bigint := floor(extract(epoch from clock_timestamp())*1000)::bigint;
 action text;
begin
 if p_event is null or p_event !~ '^[A-Za-z0-9_-]{8,150}$' or p_case is null or p_user is null or p_environment is distinct from 'sandbox'
  or p_revision is null or p_revision not between 1 and 9007199254740991
  or p_observed is null or p_observed<0 or p_observed>at_ms
  or (p_valid is not null and (p_valid<=p_observed or p_valid>9007199254740991))
  or p_outcome is null or p_outcome not in ('pending','completed','in_review','retry','denied','expired','revoked') then return 'conflict'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text||':'||p_environment,0));
 select * into a from babo_identity_intake_draft.attempts where case_id=p_case for update;
 if not found or a.superseded_at is not null or a.user_id is distinct from p_user or a.provider is distinct from p_provider
  or a.environment is distinct from p_environment or a.provider_session_id is distinct from p_session
  or a.subject_ref is distinct from p_subject or a.flow_version is distinct from p_flow
  or a.decision_scope is distinct from p_scope or p_observed<a.created_at then return 'conflict'; end if;
 select * into e from babo_identity_intake_draft.event_receipts where provider=p_provider and environment=p_environment and event_id=p_event;
 if found then
  if e.case_id=p_case then return 'duplicate'; else return 'conflict'; end if;
 end if;
 if a.revision is null then action:='applied';
 elsif p_revision<a.revision then action:='stale';
 elsif p_revision=a.revision then
  if row(a.observed_at,a.valid_until,a.provider_outcome,a.adult_confirmed,a.registry_match_confirmed,a.holder_confirmed,a.document_confirmed,a.liveness_confirmed,a.face_match_confirmed)
   is not distinct from row(p_observed,p_valid,p_outcome,p_adult,p_registry,p_holder,p_document,p_liveness,p_face) then action:='duplicate';
  else return 'conflict'; end if;
 elsif p_observed<a.observed_at or a.provider_outcome in ('revoked','expired','denied','retry') or a.adult_confirmed is false or a.review_action in ('retry','deny') then return 'conflict';
 elsif a.provider_outcome='completed' and (a.valid_until is null or a.valid_until<=at_ms) and p_outcome='completed' then return 'conflict';
 else action:='applied'; end if;
 -- Unique event receipt is acquired before state update; conflicting reuse cannot write.
 insert into babo_identity_intake_draft.event_receipts(provider,environment,event_id,case_id,revision)
 values(p_provider,p_environment,p_event,p_case,p_revision) on conflict do nothing;
 if not found then
  select * into e from babo_identity_intake_draft.event_receipts where provider=p_provider and environment=p_environment and event_id=p_event;
  if e.case_id=p_case then return 'duplicate'; else return 'conflict'; end if;
 end if;
 if action='applied' then
  update babo_identity_intake_draft.attempts set revision=p_revision,observed_at=p_observed,valid_until=p_valid,provider_outcome=p_outcome,
   adult_confirmed=p_adult,registry_match_confirmed=p_registry,holder_confirmed=p_holder,document_confirmed=p_document,
   liveness_confirmed=p_liveness,face_match_confirmed=p_face where case_id=p_case;
 end if;
 return action;
end $$;
revoke all on all functions in schema babo_identity_intake_draft from public, anon, authenticated, service_role;
-- No policies or grants; no connections to official identity cases, no production access.
-- Rollback even if executed in a compatible beta workspace.
rollback;
