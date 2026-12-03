-- Return credits for generations that never finished.
-- A pending row with no provider job is refunded after 5 minutes.
-- A pending image is refunded after 10 minutes, a pending video after 30 minutes.
-- settle_generation is the only refund. A row that is no longer pending is left alone.
-- Apply with: supabase db push
-- Do not deploy from this migration. Edge functions are deployed separately.

CREATE INDEX IF NOT EXISTS credit_ledger_pending_created
  ON private.credit_ledger (user_id, created_at)
  WHERE status = 'pending';

CREATE OR REPLACE FUNCTION private.sweep_stale_generations(p_user_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_id uuid;
  v_user uuid;
  v_count integer := 0;
  v_status text;
BEGIN
  -- Skip the row locks unless a hold is already past its limit.
  IF NOT EXISTS (
    SELECT 1
    FROM private.credit_ledger
    WHERE status = 'pending'
      AND (p_user_id IS NULL OR user_id = p_user_id)
      AND (
        (provider_job_id IS NULL AND created_at <= now() - interval '5 minutes')
        OR (job = 'image' AND created_at <= now() - interval '10 minutes')
        OR (job = 'video' AND created_at <= now() - interval '30 minutes')
      )
  ) THEN
    RETURN 0;
  END IF;

  FOR v_id, v_user IN
    SELECT id, user_id
    FROM private.credit_ledger
    WHERE status = 'pending'
      AND (p_user_id IS NULL OR user_id = p_user_id)
      AND (
        (provider_job_id IS NULL AND created_at <= now() - interval '5 minutes')
        OR (job = 'image' AND created_at <= now() - interval '10 minutes')
        OR (job = 'video' AND created_at <= now() - interval '30 minutes')
      )
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    v_status := (
      private.settle_generation(
        v_user,
        v_id,
        'failed',
        NULL,
        NULL,
        NULL,
        'Generation timed out.',
        NULL,
        NULL
      )
    )->>'status';
    IF v_status = 'refunded' THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION private.sweep_stale_generations(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.begin_generation(p_user_id uuid, p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_plan text;
  v_quote jsonb;
  v_key text := COALESCE(p_request->>'idempotencyKey', '');
  v_scope text := NULLIF(p_request->>'scopeKey', '');
  v_row private.credit_ledger;
  v_month text := to_char(timezone('utc', now()), 'YYYY-MM');
  v_day text := to_char(timezone('utc', now()), 'YYYY-MM-DD');
  v_allow_month integer;
  v_allow_day integer;
  v_credits integer;
  v_lock uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'Sign in required.');
  END IF;
  IF v_key = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'Missing idempotency key.');
  END IF;

  -- Refund this user's stale holds before a replay, so a stuck row cannot block the next attempt.
  PERFORM private.sweep_stale_generations(p_user_id);

  SELECT * INTO v_row FROM private.credit_ledger WHERE user_id = p_user_id AND idempotency_key = v_key;
  IF FOUND THEN
    RETURN private.replay_row(v_row);
  END IF;
  IF v_scope IS NOT NULL THEN
    SELECT * INTO v_row FROM private.credit_ledger
    WHERE user_id = p_user_id AND scope_key = v_scope AND status IN ('pending', 'success')
    ORDER BY created_at
    LIMIT 1;
    IF FOUND THEN
      RETURN private.replay_row(v_row);
    END IF;
  END IF;

  v_plan := private.mapped_plan(p_user_id);
  INSERT INTO private.credit_accounts (user_id, plan, spent_month, spent_day, month_key, day_key)
  VALUES (p_user_id, v_plan, 0, 0, v_month, v_day)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT user_id INTO v_lock FROM private.credit_accounts WHERE user_id = p_user_id FOR UPDATE;
  v_plan := private.mapped_plan(p_user_id);
  v_quote := private.quote_request(v_plan, p_request);
  IF COALESCE((v_quote->>'ok')::boolean, false) IS NOT TRUE THEN
    RETURN v_quote;
  END IF;
  v_credits := (v_quote->>'credits')::integer;

  UPDATE private.credit_accounts
  SET plan = v_plan,
      spent_month = CASE WHEN month_key IS DISTINCT FROM v_month THEN 0 ELSE spent_month END,
      month_key = v_month,
      spent_day = CASE WHEN day_key IS DISTINCT FROM v_day THEN 0 ELSE spent_day END,
      day_key = v_day
  WHERE user_id = p_user_id;

  SELECT credits INTO v_allow_month FROM private.credit_config WHERE key = 'allowance.' || v_plan || '.month';
  SELECT credits INTO v_allow_day FROM private.credit_config WHERE key = 'allowance.' || v_plan || '.day';
  IF v_allow_month IS NULL OR v_allow_day IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'credits_unavailable', 'message', 'Could not check credits. Nothing was generated.');
  END IF;

  IF v_credits > 0 AND EXISTS (
    SELECT 1 FROM private.credit_accounts
    WHERE user_id = p_user_id
      AND (spent_month + v_credits > v_allow_month OR spent_day + v_credits > v_allow_day)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'insufficient_credits', 'message', 'Not enough credits.');
  END IF;

  BEGIN
    UPDATE private.credit_accounts
    SET spent_month = spent_month + v_credits,
        spent_day = spent_day + v_credits
    WHERE user_id = p_user_id;

    INSERT INTO private.credit_ledger (
      user_id, idempotency_key, scope_key, job, tier, mode, duration_seconds, resolution,
      quantity, width, height, credits, estimated_cost, endpoint, status
    ) VALUES (
      p_user_id, v_key, v_scope, COALESCE(p_request->>'job', 'video'),
      v_quote->>'tier', v_quote->>'mode', NULLIF(v_quote->>'duration', '')::integer, v_quote->>'resolution',
      COALESCE((v_quote->>'quantity')::integer, 1), COALESCE((v_quote->>'width')::integer, 0), COALESCE((v_quote->>'height')::integer, 0),
      v_credits, (v_quote->>'estimatedCost')::numeric, v_quote->>'endpoint', 'pending'
    )
    RETURNING * INTO v_row;
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_row FROM private.credit_ledger
    WHERE user_id = p_user_id AND (idempotency_key = v_key OR (v_scope IS NOT NULL AND scope_key = v_scope AND status IN ('pending', 'success')))
    ORDER BY created_at
    LIMIT 1;
    IF NOT FOUND THEN
      RAISE;
    END IF;
    RETURN private.replay_row(v_row);
  END;

  RETURN (private.replay_row(v_row) || jsonb_build_object('replay', false, 'inFlight', false));
END;
$$;

CREATE OR REPLACE FUNCTION private.lookup_generation(p_user_id uuid, p_provider_job_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_row private.credit_ledger;
BEGIN
  PERFORM private.sweep_stale_generations(p_user_id);
  SELECT * INTO v_row FROM private.credit_ledger
  WHERE user_id = p_user_id AND provider_job_id = p_provider_job_id
  ORDER BY created_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  RETURN private.replay_row(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_balance()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_plan text;
  v_month text := to_char(timezone('utc', now()), 'YYYY-MM');
  v_day text := to_char(timezone('utc', now()), 'YYYY-MM-DD');
  v_spent_month integer;
  v_spent_day integer;
  v_allow_month integer;
  v_allow_day integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  -- Before the account lock, so a balance read can release a stuck hold.
  PERFORM private.sweep_stale_generations(v_uid);
  v_plan := private.mapped_plan(v_uid);
  INSERT INTO private.credit_accounts (user_id, plan, spent_month, spent_day, month_key, day_key)
  VALUES (v_uid, v_plan, 0, 0, v_month, v_day)
  ON CONFLICT (user_id) DO NOTHING;
  PERFORM 1 FROM private.credit_accounts WHERE user_id = v_uid FOR UPDATE;
  UPDATE private.credit_accounts
  SET plan = v_plan,
      spent_month = CASE WHEN month_key IS DISTINCT FROM v_month THEN 0 ELSE spent_month END,
      month_key = v_month,
      spent_day = CASE WHEN day_key IS DISTINCT FROM v_day THEN 0 ELSE spent_day END,
      day_key = v_day
  WHERE user_id = v_uid
  RETURNING spent_month, spent_day INTO v_spent_month, v_spent_day;
  SELECT credits INTO v_allow_month FROM private.credit_config WHERE key = 'allowance.' || v_plan || '.month';
  SELECT credits INTO v_allow_day FROM private.credit_config WHERE key = 'allowance.' || v_plan || '.day';
  RETURN jsonb_build_object(
    'plan', v_plan,
    'monthlyAllowance', v_allow_month,
    'dailyCap', v_allow_day,
    'spentMonth', v_spent_month,
    'spentDay', v_spent_day,
    'remainingMonth', GREATEST(0, v_allow_month - v_spent_month),
    'remainingDay', GREATEST(0, v_allow_day - v_spent_day)
  );
END;
$$;

-- Optional. pg_cron is not enabled here. After the extension is on, a schedule
-- can sweep every user. Do not insert into cron.job directly.
-- CREATE EXTENSION IF NOT EXISTS pg_cron;
-- SELECT cron.schedule(
--   'sweep-stale-generations',
--   '*/5 * * * *',
--   $$SELECT private.sweep_stale_generations(NULL)$$
-- );
