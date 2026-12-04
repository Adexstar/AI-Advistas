-- Prompt and hide flag for My generations history.
-- The prompt is stored truncated. hidden_at hides a row from the owner
-- without deleting the ledger row.
-- generation_history and hide_generation are the only client reads and writes.
-- public.credit_ledger() is unchanged.
-- Apply with: supabase db push
-- Then deploy generate-ad-image, generate-ad-video, and generate-ideogram.
-- Do not deploy from this migration. Old rows have no prompt and only provider URLs.

ALTER TABLE private.credit_ledger
  ADD COLUMN IF NOT EXISTS prompt text,
  ADD COLUMN IF NOT EXISTS hidden_at timestamptz;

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
      quantity, width, height, credits, estimated_cost, endpoint, status, prompt
    ) VALUES (
      p_user_id, v_key, v_scope, COALESCE(p_request->>'job', 'video'),
      v_quote->>'tier', v_quote->>'mode', NULLIF(v_quote->>'duration', '')::integer, v_quote->>'resolution',
      COALESCE((v_quote->>'quantity')::integer, 1), COALESCE((v_quote->>'width')::integer, 0), COALESCE((v_quote->>'height')::integer, 0),
      v_credits, (v_quote->>'estimatedCost')::numeric, v_quote->>'endpoint', 'pending', left(p_request->>'prompt', 2000)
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


REVOKE ALL ON FUNCTION private.begin_generation(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.begin_generation(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_generation(uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.generation_history(
  p_kind text DEFAULT NULL,
  p_limit integer DEFAULT 24,
  p_before timestamptz DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  job text,
  tier text,
  mode text,
  duration_seconds integer,
  resolution text,
  width integer,
  height integer,
  credits integer,
  status text,
  prompt text,
  created_at timestamptz,
  result jsonb,
  error text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    ledger.id,
    ledger.job,
    ledger.tier,
    ledger.mode,
    ledger.duration_seconds,
    ledger.resolution,
    ledger.width,
    ledger.height,
    ledger.credits,
    ledger.status,
    ledger.prompt,
    ledger.created_at,
    CASE
      WHEN ledger.result IS NULL THEN NULL
      ELSE jsonb_strip_nulls(jsonb_build_object(
        'videoUrl', CASE WHEN jsonb_typeof(ledger.result->'videoUrl') = 'string' THEN ledger.result->'videoUrl' ELSE NULL END,
        'imageUrl', CASE WHEN jsonb_typeof(ledger.result->'imageUrl') = 'string' THEN ledger.result->'imageUrl' ELSE NULL END,
        'images', CASE
          WHEN jsonb_typeof(ledger.result->'images') = 'array' THEN COALESCE((
            SELECT jsonb_agg(item ORDER BY ord)
            FROM jsonb_array_elements(ledger.result->'images') WITH ORDINALITY AS src(item, ord)
            WHERE jsonb_typeof(item) = 'string'
          ), '[]'::jsonb)
          ELSE NULL
        END,
        'paths', CASE
          WHEN jsonb_typeof(ledger.result->'paths') = 'array' THEN COALESCE((
            SELECT jsonb_agg(item ORDER BY ord)
            FROM jsonb_array_elements(ledger.result->'paths') WITH ORDINALITY AS src(item, ord)
            WHERE jsonb_typeof(item) = 'string'
          ), '[]'::jsonb)
          ELSE NULL
        END
      ))
    END,
    CASE
      WHEN ledger.status IN ('failed', 'refunded') THEN
        'Generation failed. Your ' || ledger.credits::text || ' credits were returned.'
      ELSE NULL
    END
  FROM private.credit_ledger AS ledger
  WHERE ledger.user_id = v_uid
    AND ledger.job IN ('image', 'video')
    AND ledger.hidden_at IS NULL
    AND (p_kind IS NULL OR ledger.job = p_kind)
    AND (p_before IS NULL OR ledger.created_at < p_before)
  ORDER BY ledger.created_at DESC
  LIMIT least(greatest(p_limit, 1), 50);
END;
$$;

REVOKE ALL ON FUNCTION public.generation_history(text, integer, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generation_history(text, integer, timestamptz) TO authenticated;

-- Hide is a flag, not a delete. Another user's id changes nothing.
CREATE OR REPLACE FUNCTION public.hide_generation(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  UPDATE private.credit_ledger
  SET hidden_at = now()
  WHERE id = p_id
    AND user_id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.hide_generation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hide_generation(uuid) TO authenticated;
