-- Server-only failure codes for generations that settle.
-- error_code is stored on the ledger and is not returned to clients.
-- settled_at is the first time a row becomes success or refunded.
-- Apply with: supabase db push
-- Then deploy generate-ad-image, generate-ad-video, and generate-ideogram.
-- Do not deploy from this migration.

ALTER TABLE private.credit_ledger
  ADD COLUMN IF NOT EXISTS error_code text,
  ADD COLUMN IF NOT EXISTS settled_at timestamptz;

-- Drop the previous signatures first. Creating the new argument alongside
-- them would leave two overloads, and a call could hit either one.
DROP FUNCTION IF EXISTS public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text);
DROP FUNCTION IF EXISTS private.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text);

CREATE OR REPLACE FUNCTION private.settle_generation(
  p_user_id uuid,
  p_ledger_id uuid,
  p_status text,
  p_provider_job_id text,
  p_result jsonb,
  p_actual_cost numeric,
  p_error text,
  p_status_url text,
  p_response_url text,
  p_error_code text DEFAULT NULL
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
        provider_job_id = COALESCE(p_provider_job_id, provider_job_id),
        error_code = CASE WHEN v_row.status = 'success' THEN error_code ELSE p_error_code END,
        settled_at = CASE WHEN v_row.status = 'success' THEN settled_at ELSE now() END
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
    SET status = 'refunded',
        error = p_error,
        error_code = p_error_code,
        settled_at = now()
    WHERE id = v_row.id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', 'refunded');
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
  p_response_url text DEFAULT NULL,
  p_error_code text DEFAULT NULL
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
  RETURN private.settle_generation(p_user_id, p_ledger_id, p_status, p_provider_job_id, p_result, p_actual_cost, p_error, p_status_url, p_response_url, p_error_code);
END;
$$;

REVOKE ALL ON FUNCTION private.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text, text) TO service_role;

-- Same sweep as before. The only refund is still settle_generation.
-- A timeout stores error_code 'timeout' and settled_at.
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
        NULL,
        'timeout'
      )
    )->>'status';
    IF v_status = 'refunded' THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;
