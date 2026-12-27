-- Disposable contract rehearsal; no release flags, real wallets, assets or production data.
-- Run only on disposable PostgreSQL. Actual endpoints and provider are not tested here.
begin;
create temporary table qa_principal (id text primary key, eligible boolean not null, verified boolean not null, session boolean not null);
create temporary table qa_room (id text primary key, generation integer not null, host text not null references qa_principal, active boolean not null, transport boolean not null, consent boolean not null);
create temporary table qa_entitlement (viewer text not null references qa_principal, room text not null references qa_room, generation integer not null, operation text unique not null, buyer_accepted boolean not null, reversed boolean not null, primary key(viewer,room,generation));
insert into qa_principal values ('qa-owner',true,true,true),('qa-viewer',true,true,true),('qa-other',true,true,true);
insert into qa_room values ('qa-room',1,'qa-owner',true,true,true),('qa-room-b',1,'qa-owner',true,true,true);
insert into qa_entitlement values ('qa-viewer','qa-room',1,'qa-credit-operation',true,false);
create function pg_temp.qa_premium_access(p_actor text,p_room text,p_generation integer)
returns boolean language sql security invoker set search_path=pg_temp,pg_catalog as $$
 select exists (
  select 1 from qa_room r
  join qa_principal h on h.id=r.host and h.eligible and h.verified and h.session
  join qa_principal v on v.id=p_actor and v.eligible and v.verified and v.session
  join qa_entitlement e on e.viewer=v.id and e.room=r.id and e.generation=r.generation
  where r.id=p_room and r.generation=p_generation and r.active and r.transport and r.consent and e.buyer_accepted and not e.reversed
 );
$$;
do $$
begin
 if not pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'exact eligible paid viewer denied'; end if;
 if pg_temp.qa_premium_access('qa-other','qa-room',1) or pg_temp.qa_premium_access(null,'qa-room',1) or pg_temp.qa_premium_access('qa-viewer','qa-room-b',1) then raise exception 'entitlement crossed viewer or room'; end if;
 update qa_entitlement set buyer_accepted=false;
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'unconsented payment unlocked media'; end if;
 update qa_entitlement set buyer_accepted=true;
 update qa_principal set session=false where id='qa-viewer';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'expired viewer session retained access'; end if;
 update qa_principal set session=true,eligible=false where id='qa-viewer';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'ineligible viewer retained access'; end if;
 update qa_principal set eligible=true,verified=false where id='qa-viewer';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'unverified viewer retained access'; end if;
 update qa_principal set verified=true where id='qa-viewer';
 update qa_principal set verified=false where id='qa-owner';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'lost host verification retained access'; end if;
 update qa_principal set verified=true where id='qa-owner';
 update qa_room set consent=false where id='qa-room';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'consent revocation ignored'; end if;
 update qa_room set consent=true,transport=false where id='qa-room';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'untrusted transport accepted'; end if;
 update qa_room set transport=true,active=false where id='qa-room';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'ended room accepted'; end if;
 update qa_room set active=true where id='qa-room';
 update qa_entitlement set reversed=true;
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) then raise exception 'reversed debit retained access'; end if;
 update qa_entitlement set reversed=false;
 update qa_room set generation=2 where id='qa-room';
 if pg_temp.qa_premium_access('qa-viewer','qa-room',1) or pg_temp.qa_premium_access('qa-viewer','qa-room',2) then raise exception 'prior stream session retained access'; end if;
end $$;
select 'PASS' as premium_entitlement_rehearsal;
rollback;
