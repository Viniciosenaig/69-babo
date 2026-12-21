-- DRAFT ONLY: isolated migration design. DO NOT RUN on the official project.
-- No browser, service-role writer or real provider is authorized here.
-- A future reviewed transaction must bind the current server-created attempt, event,
-- immutable provider revision and terminal/manual decision before committing to identity cases.
begin;
create schema if not exists babo_identity_intake_draft;
revoke all on schema babo_identity_intake_draft from public, anon, authenticated, service_role;
create table babo_identity_intake_draft.attempts (
 case_id uuid primary key,
 user_id uuid not null,
 provider text not null check (provider ~ '^[a-z0-9_-]{1,40}$'),
 environment text not null check (environment in ('sandbox','production')),
 provider_session_id text not null check (provider_session_id ~ '^[A-Za-z0-9_-]{8,150}$'),
 subject_ref text not null check (subject_ref ~ '^[A-Za-z0-9_-]{8,150}$'),
 flow_version text not null check (flow_version ~ '^[A-Za-z0-9_-]{8,150}$'),
 decision_scope text not null check (decision_scope in ('age','identity')),
 created_at timestamptz not null,
 superseded_at timestamptz,
 revision bigint check (revision between 1 and 9007199254740991),
 observed_at timestamptz,
 valid_until timestamptz,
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
 check (valid_until is null or (observed_at is not null and valid_until > observed_at))
);
create unique index identity_attempt_current_once
 on babo_identity_intake_draft.attempts(user_id,environment) where superseded_at is null;
create table babo_identity_intake_draft.event_receipts (
 provider text not null,
 environment text not null,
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
-- Intentionally no policies, grant, function, trigger, backfill or changes to existing tables.
-- The production transactional writer and expiry reconciliation are not implemented.
-- Roll back even if accidentally executed; turn this design into an approved migration first.
rollback;
