-- Dedicated free two-device test. Camera source is a browser declaration, never hardware attestation.
create table beta_internal.rtc_pair_release(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into beta_internal.rtc_pair_release values(true,false);
alter table beta_internal.rtc_pair_release enable row level security;
revoke all on beta_internal.rtc_pair_release from public,anon,authenticated;
alter table beta_internal.rtc_hardware_checks drop constraint rtc_hardware_checks_rtc_id_source_key;
alter table beta_internal.rtc_hardware_checks drop constraint rtc_hardware_checks_source_check;
alter table beta_internal.rtc_hardware_checks add constraint rtc_hardware_checks_source_check check(source in('camera','sample','camera_pair'));
create unique index rtc_hardware_mixed_source_unique on beta_internal.rtc_hardware_checks(rtc_id,source) where source in('camera','sample');
create function beta_internal.rtc_pair_available() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and beta_internal.rtc_ready() and coalesce((select enabled from beta_internal.rtc_pair_release where singleton),false)
$$;
create or replace function beta_internal.rtc_hardware_mark_ready(p_thread uuid,p_call uuid,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();gate boolean;result jsonb;c beta_internal.rtc_sessions%rowtype;existing text;peer uuid;
begin
 if actor is null or p_thread is null or p_call is null or p_mode is null or p_mode not in('camera','sample','camera_pair') then raise exception 'Modo inválido' using errcode='22023';end if;
 if p_mode='camera_pair' then
  select enabled into gate from beta_internal.rtc_pair_release where singleton for share;
  if gate is distinct from true or not beta_internal.rtc_pair_available() then raise exception 'Teste em dois aparelhos indisponível' using errcode='42501';end if;
 else
  select enabled into gate from beta_internal.rtc_hardware_release where singleton for share;
  if gate is distinct from true or not beta_internal.rtc_hardware_available() then raise exception 'Teste de câmera indisponível' using errcode='42501';end if;
 end if;
 -- State action verifies thread membership and locks the thread before the declaration.
 result:=beta_internal.rtc_action(p_thread,'state');
 select * into c from beta_internal.rtc_sessions where id=p_call and thread_id=p_thread and actor in(caller_id,callee_id);
 if not found or result->'call'->>'id' is distinct from p_call::text then raise exception 'Chamada desatualizada' using errcode='22023';end if;
 if c.meter_paid then raise exception 'Somente chamada gratuita' using errcode='42501';end if;
 if c.state<>'accepted' then raise exception 'Aceite a chamada' using errcode='22023';end if;
 peer:=case when actor=c.caller_id then c.callee_id else c.caller_id end;
 select source into existing from beta_internal.rtc_hardware_checks where rtc_id=p_call and participant_id=actor;
 if found and existing<>p_mode then raise exception 'Não é possível trocar a fonte durante o teste' using errcode='22023';end if;
 if (result->'call'->>'my_ready')::boolean and existing is null then raise exception 'Inicie novo teste' using errcode='22023';end if;
 if (result->'call'->>'peer_ready')::boolean and not exists(select 1 from beta_internal.rtc_hardware_checks where rtc_id=p_call and participant_id=peer) then raise exception 'O outro perfil precisa abrir a mesma modalidade' using errcode='22023';end if;
 if exists(select 1 from beta_internal.rtc_hardware_checks where rtc_id=p_call and participant_id<>actor and ((source='camera_pair')<>(p_mode='camera_pair') or (p_mode<>'camera_pair' and source=p_mode))) then raise exception 'Escolha a modalidade correspondente' using errcode='22023';end if;
 insert into beta_internal.rtc_hardware_checks(rtc_id,participant_id,source) values(p_call,actor,p_mode) on conflict(rtc_id,participant_id) do nothing;
 return beta_internal.rtc_action(p_thread,'ready',p_call);
end $$;
create or replace function beta_internal.rtc_hardware_cancel_on_release() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.enabled and not new.enabled then
  update beta_internal.rtc_sessions set state='cancelled',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null
  where not meter_paid and state in('pending','accepted') and id in(select rtc_id from beta_internal.rtc_hardware_checks where source in('camera','sample'));
 end if;return new;
end $$;
create function beta_internal.rtc_pair_cancel_on_release() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.enabled and not new.enabled then
  update beta_internal.rtc_sessions set state='cancelled',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null
  where not meter_paid and state in('pending','accepted') and id in(select rtc_id from beta_internal.rtc_hardware_checks where source='camera_pair');
 end if;return new;
end $$;
create trigger rtc_pair_release_cancel after update of enabled on beta_internal.rtc_pair_release for each row execute function beta_internal.rtc_pair_cancel_on_release();
create function public.beta_rtc_pair_available() returns boolean language sql stable set search_path='' as $$select beta_internal.rtc_pair_available()$$;
revoke all on function beta_internal.rtc_pair_available(),beta_internal.rtc_pair_cancel_on_release(),public.beta_rtc_pair_available() from public,anon,authenticated;
grant execute on function beta_internal.rtc_pair_available(),public.beta_rtc_pair_available() to authenticated;
