-- Local PostgreSQL lab only. No provider calls, real balances, or public objects.
CREATE TEMP TABLE lab_wallet_packages(
  id text PRIMARY KEY, coins integer NOT NULL CHECK(coins>0),
  price_cents integer NOT NULL CHECK(price_cents>0), intro boolean NOT NULL
);
CREATE TEMP TABLE lab_wallet_orders(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer uuid NOT NULL, request_key uuid NOT NULL,
  package_id text NOT NULL REFERENCES lab_wallet_packages(id),
  coins integer NOT NULL CHECK(coins>0), price_cents integer NOT NULL CHECK(price_cents>0),
  intro boolean NOT NULL, status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','credited','cancelled')), UNIQUE(buyer,request_key)
);
CREATE UNIQUE INDEX lab_one_intro_reservation ON lab_wallet_orders(buyer)
  WHERE intro AND status IN ('pending','credited');
CREATE TEMP TABLE lab_wallet_credits(
  payment_id text PRIMARY KEY CHECK(payment_id ~ '^[1-9][0-9]{0,24}$'),
  order_id uuid NOT NULL UNIQUE REFERENCES lab_wallet_orders(id),
  buyer uuid NOT NULL, coins integer NOT NULL CHECK(coins>0)
);

CREATE FUNCTION pg_temp.lab_order(buyer_arg uuid, req_arg uuid, package_arg text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE existing pg_temp.lab_wallet_orders%ROWTYPE; pkg pg_temp.lab_wallet_packages%ROWTYPE; created uuid;
BEGIN
  IF buyer_arg IS NULL OR req_arg IS NULL THEN RAISE EXCEPTION 'buyer and request required'; END IF;
  SELECT * INTO existing FROM pg_temp.lab_wallet_orders WHERE buyer=buyer_arg AND request_key=req_arg;
  IF FOUND THEN
    IF existing.package_id<>package_arg OR package_arg IS NULL THEN RAISE EXCEPTION 'request payload conflict'; END IF;
    RETURN existing.id;
  END IF;
  SELECT * INTO pkg FROM pg_temp.lab_wallet_packages WHERE id=package_arg;
  IF NOT FOUND THEN RAISE EXCEPTION 'package unavailable'; END IF;
  INSERT INTO pg_temp.lab_wallet_orders(buyer,request_key,package_id,coins,price_cents,intro)
  VALUES(buyer_arg,req_arg,pkg.id,pkg.coins,pkg.price_cents,pkg.intro)
  ON CONFLICT(buyer,request_key) DO NOTHING RETURNING id INTO created;
  IF created IS NOT NULL THEN RETURN created; END IF;
  SELECT * INTO STRICT existing FROM pg_temp.lab_wallet_orders WHERE buyer=buyer_arg AND request_key=req_arg;
  IF existing.package_id<>package_arg THEN RAISE EXCEPTION 'request payload conflict'; END IF;
  RETURN existing.id;
END$$;

CREATE FUNCTION pg_temp.lab_settle(order_arg uuid, payment_arg text, price_arg integer, environment_arg text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE o pg_temp.lab_wallet_orders%ROWTYPE; receipt text; booked uuid;
BEGIN
  -- Inputs model a separate, freshly authenticated provider read. This is not
  -- a client RPC and never authorizes a real payment.
  IF environment_arg IS DISTINCT FROM 'sandbox' OR payment_arg IS NULL OR
     payment_arg !~ '^[1-9][0-9]{0,24}$' THEN RETURN 'hold'; END IF;
  SELECT * INTO o FROM pg_temp.lab_wallet_orders WHERE id=order_arg FOR UPDATE;
  IF NOT FOUND OR price_arg IS DISTINCT FROM o.price_cents THEN RETURN 'hold'; END IF;
  IF o.status='credited' THEN
    SELECT payment_id INTO receipt FROM pg_temp.lab_wallet_credits WHERE order_id=o.id;
    RETURN CASE WHEN receipt=payment_arg THEN 'duplicate' ELSE 'hold' END;
  END IF;
  IF o.status<>'pending' THEN RETURN 'hold'; END IF;
  INSERT INTO pg_temp.lab_wallet_credits(payment_id,order_id,buyer,coins)
    VALUES(payment_arg,o.id,o.buyer,o.coins)
    ON CONFLICT DO NOTHING RETURNING order_id INTO booked;
  IF booked IS NULL THEN RETURN 'hold'; END IF;
  UPDATE pg_temp.lab_wallet_orders SET status='credited' WHERE id=o.id;
  RETURN 'credited';
END$$;
