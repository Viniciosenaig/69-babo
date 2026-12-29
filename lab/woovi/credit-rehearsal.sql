-- Disposable test fixture only. Never apply this schema to a connected database.
create table woovi_orders (
  id uuid primary key, buyer uuid not null, amount integer not null check(amount>0),
  coins integer not null check(coins>0), transaction_id text not null unique
);
create table woovi_credits (
  order_id uuid primary key references woovi_orders, end_to_end_id text not null unique,
  buyer uuid not null, coins integer not null check(coins>0)
);
create function woovi_credit(p_order uuid,p_amount int,p_transaction text,p_payment text)
returns text language plpgsql set search_path=public,pg_catalog as $$
declare o woovi_orders; found_credit woovi_credits;
begin
  select * into strict o from woovi_orders where id=p_order for update;
  if p_amount is distinct from o.amount or p_transaction is distinct from o.transaction_id
     or p_payment is null or p_payment !~ '^E[0-9]{8}[0-9A-Za-z]{23}$' then
    raise exception 'invalid payment';
  end if;
  insert into woovi_credits values(o.id,p_payment,o.buyer,o.coins) on conflict do nothing;
  if found then return 'credited'; end if;
  select * into found_credit from woovi_credits where order_id=o.id;
  if found and found_credit.end_to_end_id=p_payment then return 'already_credited'; end if;
  raise exception 'credit conflict';
end $$;
revoke all on function woovi_credit(uuid,int,text,text) from public;
