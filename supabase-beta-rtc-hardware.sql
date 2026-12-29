-- Beta-only, free mixed-source test. Reports user-selected browser media source;
-- the database does not collect device identifiers, camera images, audio or recordings.
create table beta_internal.rtc_hardware_release(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into beta_internal.rtc_hardware_release values(true,false);
create table beta_internal.rtc_hardware_checks(
 rtc_id uuid not null references beta_internal.rtc_sessions(id) on delete cascade,
 participant_id uuid not null references auth.users(id) on delete cascade,
 source text not null check(source in('camera','sample')),
 declared_at timestamptz not null default clock_timestamp(),
 primary key(rtc_id,participant_id),unique(rtc_id,source)
);
alter table beta_internal.rtc_hardware_release enable row level security;
alter table beta_internal.rtc_hardware_checks enable row level security;
revoke all on beta_internal.rtc_hardware_release,beta_internal.rtc_hardware_checks from public,anon,authenticated;
create function beta_internal.rtc_hardware_available() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and beta_internal.rtc_ready() and coalesce((select enabled from beta_internal.rtc_hardware_release where singleton),false)
$$;
create function beta_internal.rtc_hardware_mark_ready(p_thread uuid,p_call uuid,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();gate boolean;result jsonb;c beta_internal.rtc_sessions%rowtype;existing text;
begin
 if actor is null or p_thread is null or p_call is null or p_mode is null or p_mode not in('camera','sample') then raise exception 'Modo inválido' using errcode='22023';end if;
 select enabled into gate from beta_internal.rtc_hardware_release where singleton for share;
 if gate is distinct from true or not beta_internal.rtc_hardware_available() then raise exception 'Teste de câmera indisponível' using errcode='42501';end if;
 -- Existing checked RPC serializes the thread and verifies both authorized testers.
 -- Any error below rolls back its readiness change, preserving billing isolation.
 result:=beta_internal.rtc_action(p_thread,'ready',p_call);
 select * into c from beta_internal.rtc_sessions where id=p_call and thread_id=p_thread and actor in(caller_id,callee_id);
 if not found or c.meter_paid or c.state<>'accepted' or result->'call'->>'id'<>p_call::text then raise exception 'Somente chamada gratuita aceita' using errcode='42501';end if;
 select source into existing from beta_internal.rtc_hardware_checks where rtc_id=p_call and participant_id=actor;
 if found and existing<>p_mode then raise exception 'Não é possível trocar a fonte durante o teste' using errcode='22023';end if;
 if exists(select 1 from beta_internal.rtc_hardware_checks where rtc_id=p_call and source=p_mode and participant_id<>actor) then raise exception 'Escolha a outra fonte de mídia' using errcode='22023';end if;
 insert into beta_internal.rtc_hardware_checks(rtc_id,participant_id,source) values(p_call,actor,p_mode) on conflict(rtc_id,participant_id) do nothing;
 return result;
end $$;
create function beta_internal.rtc_hardware_cancel_on_release() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.enabled and not new.enabled then
  update beta_internal.rtc_sessions set state='cancelled',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null
  where not meter_paid and state in('pending','accepted') and id in(select rtc_id from beta_internal.rtc_hardware_checks);
 end if;return new;
end $$;
create trigger rtc_hardware_release_cancel after update of enabled on beta_internal.rtc_hardware_release for each row execute function beta_internal.rtc_hardware_cancel_on_release();
create function public.beta_rtc_hardware_available() returns boolean language sql stable set search_path='' as $$select beta_internal.rtc_hardware_available()$$;
create function public.beta_rtc_hardware_mark_ready(p_thread uuid,p_call uuid,p_mode text) returns jsonb language sql set search_path='' as $$select beta_internal.rtc_hardware_mark_ready(p_thread,p_call,p_mode)$$;
revoke all on function beta_internal.rtc_hardware_available(),beta_internal.rtc_hardware_mark_ready(uuid,uuid,text),beta_internal.rtc_hardware_cancel_on_release(),public.beta_rtc_hardware_available(),public.beta_rtc_hardware_mark_ready(uuid,uuid,text) from public,anon,authenticated;
grant execute on function beta_internal.rtc_hardware_available(),beta_internal.rtc_hardware_mark_ready(uuid,uuid,text),public.beta_rtc_hardware_available(),public.beta_rtc_hardware_mark_ready(uuid,uuid,text) to authenticated;
