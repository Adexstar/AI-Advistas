-- Credit ledger. Holds are checked and written here, then the Edge Function
-- calls the provider. Polls do not open a second hold. Failed jobs are refunded.
-- Authenticated clients can read their own balance. They cannot debit.

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.credit_config (
  key text PRIMARY KEY,
  credits integer,
  unit_cost numeric,
  text_value text
);

INSERT INTO private.credit_config (key, credits, unit_cost, text_value) VALUES
  ('allowance.free.month', 100, NULL, NULL),
  ('allowance.free.day', 40, NULL, NULL),
  ('allowance.starter.month', 500, NULL, NULL),
  ('allowance.starter.day', 100, NULL, NULL),
  ('allowance.pro.month', 2000, NULL, NULL),
  ('allowance.pro.day', 400, NULL, NULL),
  ('video.i2v.good.480', 4, 0.025, NULL),
  ('video.i2v.good.720', 6, 0.04, NULL),
  ('video.i2v.better.480', 7, 0.05, NULL),
  ('video.i2v.better.720', 11, 0.08, NULL),
  ('video.i2v.best.480', 22, 0.168, NULL),
  ('video.i2v.best.720', 22, 0.168, NULL),
  ('video.v2v.good.480', 8, 0.06, NULL),
  ('video.v2v.good.720', 11, 0.08, NULL),
  ('video.v2v.better.480', 17, 0.126, NULL),
  ('video.v2v.better.720', 17, 0.126, NULL),
  ('video.v2v.best.480', 22, 0.168, NULL),
  ('video.v2v.best.720', 22, 0.168, NULL),
  ('video.reference.good.480', 7, 0.05, NULL),
  ('video.reference.good.720', 11, 0.08, NULL),
  ('video.reference.better.480', 7, 0.05, NULL),
  ('video.reference.better.720', 13, 0.10, NULL),
  ('video.reference.best.480', 19, 0.14, NULL),
  ('video.reference.best.720', 19, 0.14, NULL),
  ('image.flux', 1, 0.003, NULL),
  ('image.ideogram.turbo.square', 1, 0.008, NULL),
  ('image.ideogram.turbo.large', 2, 0.016, NULL),
  ('image.ideogram.balanced.square', 2, 0.015, NULL),
  ('image.ideogram.balanced.tall', 3, 0.020, NULL),
  ('image.ideogram.balanced.story', 4, 0.030, NULL),
  ('job.ad_copy', 0, 0, NULL),
  ('endpoint.i2v.good', NULL, NULL, 'minimax/h3-max-turbo/image-to-video'),
  ('endpoint.i2v.better', NULL, NULL, 'minimax/h3-max/image-to-video'),
  ('endpoint.i2v.best', NULL, NULL, 'fal-ai/kling-video/v3/pro/image-to-video'),
  ('endpoint.v2v.good', NULL, NULL, 'xai/grok-imagine-video/edit-video'),
  ('endpoint.v2v.better', NULL, NULL, 'fal-ai/kling-video/o3/standard/video-to-video/edit'),
  ('endpoint.v2v.best', NULL, NULL, 'fal-ai/kling-video/o3/pro/video-to-video/edit'),
  ('endpoint.reference.good', NULL, NULL, 'minimax/h3-max-turbo/reference-to-video'),
  ('endpoint.reference.better', NULL, NULL, 'alibaba/wan-3.0/reference-to-video'),
  ('endpoint.reference.best', NULL, NULL, 'fal-ai/kling-video/o3/pro/reference-to-video'),
  ('endpoint.flux', NULL, NULL, 'fal-ai/flux/schnell'),
  ('endpoint.ideogram', NULL, NULL, 'ideogram/v4')
ON CONFLICT (key) DO UPDATE SET credits = EXCLUDED.credits, unit_cost = EXCLUDED.unit_cost, text_value = EXCLUDED.text_value;

CREATE TABLE IF NOT EXISTS private.credit_accounts (
  user_id uuid PRIMARY KEY,
  plan text NOT NULL,
  spent_month integer NOT NULL DEFAULT 0,
  spent_day integer NOT NULL DEFAULT 0,
  month_key text NOT NULL,
  day_key text NOT NULL
);

CREATE TABLE IF NOT EXISTS private.credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  scope_key text,
  job text NOT NULL,
  tier text,
  mode text NOT NULL,
  duration_seconds integer,
  resolution text,
  quantity integer NOT NULL DEFAULT 1,
  width integer NOT NULL DEFAULT 0,
  height integer NOT NULL DEFAULT 0,
  credits integer NOT NULL,
  estimated_cost numeric,
  actual_cost numeric,
  endpoint text,
  provider_job_id text,
  status_url text,
  response_url text,
  status text NOT NULL CHECK (status IN ('pending', 'success', 'failed', 'refunded')),
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_user_key ON private.credit_ledger (user_id, idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_open_scope ON private.credit_ledger (user_id, scope_key) WHERE status IN ('pending', 'success') AND scope_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS credit_ledger_job ON private.credit_ledger (provider_job_id);
CREATE INDEX IF NOT EXISTS credit_ledger_user_created ON private.credit_ledger (user_id, created_at DESC);

ALTER TABLE private.credit_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.credit_config ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.is_service()
RETURNS boolean
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  role text := current_setting('request.jwt.claim.role', true);
  claims text := current_setting('request.jwt.claims', true);
BEGIN
  IF role = 'service_role' THEN
    RETURN true;
  END IF;
  IF claims IS NULL OR claims = '' THEN
    RETURN false;
  END IF;
  RETURN (claims::jsonb ->> 'role') = 'service_role';
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION private.mapped_plan(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_plan text;
  v_status text;
  v_end timestamptz;
BEGIN
  SELECT s.plan, s.status, s.current_period_end
    INTO v_plan, v_status, v_end
  FROM public.subscriptions s
  WHERE s.user_id = p_user_id
  ORDER BY s.current_period_end DESC NULLS LAST
  LIMIT 1;
  IF v_plan IS NULL OR v_status IS DISTINCT FROM 'active' OR v_end IS NULL OR v_end < now() THEN
    RETURN 'free';
  END IF;
  IF lower(v_plan) IN ('pro', 'enterprise') THEN
    RETURN 'pro';
  END IF;
  IF lower(v_plan) = 'starter' THEN
    RETURN 'starter';
  END IF;
  RETURN 'free';
END;
$$;

CREATE OR REPLACE FUNCTION private.max_video_seconds(p_plan text, p_tier text, p_mode text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_plan = 'free' AND p_tier <> 'good' THEN 0
    WHEN p_plan = 'starter' AND p_tier = 'best' THEN 0
    WHEN p_plan NOT IN ('free', 'starter', 'pro') THEN 0
    ELSE LEAST(
      CASE
        WHEN p_plan = 'free' THEN 5
        WHEN p_plan = 'starter' AND p_tier = 'good' THEN 10
        WHEN p_plan = 'starter' THEN 8
        WHEN p_tier = 'best' THEN 8
        ELSE 12
      END,
      CASE WHEN p_mode = 'v2v' AND p_tier = 'good' THEN 8 ELSE 12 END
    )
  END;
$$;

CREATE OR REPLACE FUNCTION private.quote_request(p_plan text, p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_job text := COALESCE(p_request->>'job', '');
  v_tier text := COALESCE(p_request->>'tier', 'good');
  v_resolution text := COALESCE(p_request->>'resolution', '480p');
  v_mode text;
  v_images integer := COALESCE((p_request->>'imageCount')::integer, 0);
  v_videos integer := COALESCE((p_request->>'videoCount')::integer, 0);
  v_ref_videos integer := COALESCE((p_request->>'referenceVideoCount')::integer, 0);
  v_duration integer;
  v_max integer;
  v_rate integer;
  v_unit numeric;
  v_endpoint text;
  v_width integer;
  v_height integer;
  v_bucket text;
  v_quantity integer;
  v_speed text;
  v_aspect numeric;
  v_credits integer;
  v_cost numeric;
BEGIN
  IF v_job = 'ad_copy' THEN
    RETURN jsonb_build_object('ok', true, 'credits', 0, 'estimatedCost', 0, 'endpoint', NULL, 'mode', 'copy', 'tier', NULL, 'duration', NULL, 'resolution', NULL, 'width', 0, 'height', 0, 'quantity', 1);
  END IF;

  IF v_job = 'image' THEN
    v_quantity := LEAST(4, GREATEST(1, COALESCE((p_request->>'quantity')::integer, 1)));
    v_width := COALESCE(NULLIF((p_request->>'width')::integer, 0), 1024);
    v_height := COALESCE(NULLIF((p_request->>'height')::integer, 0), 1024);
    IF v_width < 0 THEN v_width := 1024; END IF;
    IF v_height < 0 THEN v_height := 1024; END IF;
    v_aspect := v_height::numeric / GREATEST(v_width, 1);
    IF v_aspect >= 1.5 THEN
      v_width := 1080; v_height := 1920; v_bucket := 'story';
    ELSIF v_aspect > 1.15 THEN
      v_width := 1024; v_height := 1280; v_bucket := 'tall';
    ELSE
      v_width := 1024; v_height := 1024; v_bucket := 'square';
    END IF;
    v_speed := COALESCE(p_request->>'speed', 'turbo');
    IF COALESCE((p_request->>'textInImage')::boolean, false) THEN
      IF v_speed = 'balanced' AND p_plan = 'free' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That image setting is available on paid plans.');
      END IF;
      IF v_speed = 'balanced' THEN
        SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config
        WHERE key = CASE v_bucket WHEN 'square' THEN 'image.ideogram.balanced.square' WHEN 'tall' THEN 'image.ideogram.balanced.tall' ELSE 'image.ideogram.balanced.story' END;
      ELSE
        SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config
        WHERE key = CASE WHEN v_bucket = 'square' THEN 'image.ideogram.turbo.square' ELSE 'image.ideogram.turbo.large' END;
      END IF;
      SELECT text_value INTO v_endpoint FROM private.credit_config WHERE key = 'endpoint.ideogram';
      v_mode := 'ideogram';
    ELSE
      SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config WHERE key = 'image.flux';
      SELECT text_value INTO v_endpoint FROM private.credit_config WHERE key = 'endpoint.flux';
      v_mode := 'flux';
    END IF;
    IF v_rate IS NULL OR v_endpoint IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That choice is not priced.');
    END IF;
    RETURN jsonb_build_object('ok', true, 'credits', v_rate * v_quantity, 'estimatedCost', round(v_unit * v_quantity, 4), 'endpoint', v_endpoint, 'mode', v_mode, 'tier', NULL, 'duration', NULL, 'resolution', NULL, 'width', v_width, 'height', v_height, 'quantity', v_quantity);
  END IF;

  IF v_job <> 'video' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'That choice is not priced.');
  END IF;
  IF v_ref_videos > 0 OR (v_videos > 0 AND v_images >= 2) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Reference videos are not available yet.');
  END IF;
  IF v_videos > 0 THEN
    v_mode := 'v2v';
  ELSIF v_images >= 2 THEN
    v_mode := 'reference';
  ELSIF v_images = 1 THEN
    v_mode := 'i2v';
  ELSE
    RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Add a photo or a video. Text alone cannot generate a video.');
  END IF;
  IF v_tier NOT IN ('good', 'better', 'best') OR (p_plan = 'free' AND v_tier <> 'good') OR (p_plan = 'starter' AND v_tier = 'best') OR (p_plan = 'pro' AND false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', CASE WHEN v_tier = 'best' THEN 'Best is available on Pro.' ELSE 'That quality is not available on this plan.' END);
  END IF;
  IF v_resolution NOT IN ('480p', '720p') OR (p_plan = 'free' AND v_resolution <> '480p') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That resolution is not available on this plan.');
  END IF;
  IF COALESCE(p_request->>'duration', '') !~ '^[0-9]+$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That length is longer than this plan allows.');
  END IF;
  v_duration := (p_request->>'duration')::integer;
  v_max := private.max_video_seconds(p_plan, v_tier, v_mode);
  IF v_duration < 5 OR v_duration > v_max THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That length is longer than this plan allows.');
  END IF;
  SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config
  WHERE key = 'video.' || v_mode || '.' || v_tier || '.' || CASE WHEN v_resolution = '720p' THEN '720' ELSE '480' END;
  SELECT text_value INTO v_endpoint FROM private.credit_config
  WHERE key = 'endpoint.' || v_mode || '.' || v_tier;
  IF v_rate IS NULL OR v_endpoint IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That choice is not priced.');
  END IF;
  v_credits := v_rate * v_duration;
  v_cost := round(v_unit * v_duration, 4);
  RETURN jsonb_build_object('ok', true, 'credits', v_credits, 'estimatedCost', v_cost, 'endpoint', v_endpoint, 'mode', v_mode, 'tier', v_tier, 'duration', v_duration, 'resolution', v_resolution, 'width', 0, 'height', 0, 'quantity', 1);
END;
$$;

CREATE OR REPLACE FUNCTION private.replay_row(p_row private.credit_ledger)
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT jsonb_build_object(
    'ok', true,
    'replay', true,
    'inFlight', p_row.status = 'pending' AND p_row.provider_job_id IS NULL,
    'ledgerId', p_row.id,
    'status', p_row.status,
    'credits', p_row.credits,
    'endpoint', p_row.endpoint,
    'estimatedCost', p_row.estimated_cost,
    'mode', p_row.mode,
    'duration', p_row.duration_seconds,
    'resolution', p_row.resolution,
    'width', p_row.width,
    'height', p_row.height,
    'quantity', p_row.quantity,
    'providerJobId', p_row.provider_job_id,
    'result', COALESCE(p_row.result, 'null'::jsonb),
    'statusUrl', p_row.status_url,
    'responseUrl', p_row.response_url
  );
$$;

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

CREATE OR REPLACE FUNCTION private.settle_generation(
  p_user_id uuid,
  p_ledger_id uuid,
  p_status text,
  p_provider_job_id text,
  p_result jsonb,
  p_actual_cost numeric,
  p_error text,
  p_status_url text,
  p_response_url text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_row private.credit_ledger;
  v_month text := to_char(timezone('utc', now()), 'YYYY-MM');
  v_day text := to_char(timezone('utc', now()), 'YYYY-MM-DD');
BEGIN
  SELECT * INTO v_row FROM private.credit_ledger WHERE id = p_ledger_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That generation was not found.');
  END IF;
  PERFORM 1 FROM private.credit_accounts WHERE user_id = p_user_id FOR UPDATE;

  IF p_status = 'pending' THEN
    IF v_row.status = 'pending' THEN
      UPDATE private.credit_ledger
      SET provider_job_id = COALESCE(p_provider_job_id, provider_job_id),
          status_url = COALESCE(p_status_url, status_url),
          response_url = COALESCE(p_response_url, response_url)
      WHERE id = v_row.id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'status', 'pending');
  END IF;

  IF p_status = 'success' THEN
    IF v_row.status = 'refunded' THEN
      UPDATE private.credit_accounts
      SET spent_month = spent_month + v_row.credits,
          spent_day = spent_day + v_row.credits
      WHERE user_id = p_user_id;
    END IF;
    UPDATE private.credit_ledger
    SET status = 'success',
        result = COALESCE(p_result, result),
        actual_cost = COALESCE(p_actual_cost, actual_cost),
        provider_job_id = COALESCE(p_provider_job_id, provider_job_id)
    WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', true, 'status', 'success');
  END IF;

  IF v_row.status = 'success' THEN
    RETURN jsonb_build_object('ok', true, 'status', 'success');
  END IF;
  IF v_row.status = 'pending' THEN
    UPDATE private.credit_accounts
    SET spent_month = GREATEST(0, CASE WHEN month_key = v_month THEN spent_month - v_row.credits ELSE spent_month END),
        spent_day = GREATEST(0, CASE WHEN day_key = v_day THEN spent_day - v_row.credits ELSE spent_day END)
    WHERE user_id = p_user_id;
    UPDATE private.credit_ledger
    SET status = 'refunded', error = p_error
    WHERE id = v_row.id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', 'refunded');
END;
$$;

CREATE OR REPLACE FUNCTION private.lookup_generation(p_user_id uuid, p_provider_job_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_row private.credit_ledger;
BEGIN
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

CREATE OR REPLACE FUNCTION public.begin_generation(p_user_id uuid, p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT private.is_service() THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  RETURN private.begin_generation(p_user_id, p_request);
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_generation(
  p_user_id uuid,
  p_ledger_id uuid,
  p_status text,
  p_provider_job_id text DEFAULT NULL,
  p_result jsonb DEFAULT NULL,
  p_actual_cost numeric DEFAULT NULL,
  p_error text DEFAULT NULL,
  p_status_url text DEFAULT NULL,
  p_response_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT private.is_service() THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  RETURN private.settle_generation(p_user_id, p_ledger_id, p_status, p_provider_job_id, p_result, p_actual_cost, p_error, p_status_url, p_response_url);
END;
$$;

CREATE OR REPLACE FUNCTION public.lookup_generation(p_user_id uuid, p_provider_job_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT private.is_service() THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  RETURN private.lookup_generation(p_user_id, p_provider_job_id);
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

CREATE OR REPLACE FUNCTION public.credit_ledger()
RETURNS jsonb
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
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', id,
      'job', job,
      'tier', tier,
      'mode', mode,
      'duration', duration_seconds,
      'resolution', resolution,
      'credits', credits,
      'status', status,
      'createdAt', created_at
    ) ORDER BY created_at DESC)
    FROM (
      SELECT * FROM private.credit_ledger
      WHERE user_id = v_uid
      ORDER BY created_at DESC
      LIMIT 50
    ) recent
  ), '[]'::jsonb);
END;
$$;

-- The old quota increment is retired. Calling it no longer adds usage.
CREATE OR REPLACE FUNCTION public.consume_quota(p_feature text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := (SELECT auth.uid());
  used integer;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT usage_count INTO used
  FROM public.user_usage
  WHERE user_id = uid AND feature = COALESCE(NULLIF(p_feature, ''), 'ai_generations');
  RETURN jsonb_build_object('allowed', false, 'used', COALESCE(used, 0), 'limit', 0, 'replaced', true);
END;
$$;

REVOKE ALL ON FUNCTION private.is_service() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mapped_plan(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.max_video_seconds(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.quote_request(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.replay_row(private.credit_ledger) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.begin_generation(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.lookup_generation(uuid, text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.begin_generation(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lookup_generation(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_generation(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.lookup_generation(uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.credit_balance() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.credit_ledger() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.credit_balance() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.credit_ledger() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.consume_quota(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_quota(text) TO service_role;
