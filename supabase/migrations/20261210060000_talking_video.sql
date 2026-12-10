-- Talking UGC video. Billed per second. The numbers match quoteVideo({ mode: 'talking' })
-- in supabase/functions/_shared/lockedPlan.ts and src/services/billing/lockedPlan.ts.
-- Free is refused. Starter is Better, up to 15 seconds (about 225 characters).
-- Pro Better and Best run up to 30 seconds (about 450 characters).
-- The owner applies this with: supabase db push
-- Then redeploy the generate-ad-video Edge Function.
-- Do not deploy from this migration.

INSERT INTO private.credit_config (key, credits, unit_cost, text_value) VALUES
  ('video.talking.better.480', 8, 0, NULL),
  ('video.talking.better.720', 8, 0, NULL),
  ('video.talking.best.480', 15, 0, NULL),
  ('video.talking.best.720', 15, 0, NULL),
  ('endpoint.talking.better', NULL, NULL, 'fal-ai/kling-video/ai-avatar/v2/standard'),
  ('endpoint.talking.best', NULL, NULL, 'fal-ai/kling-video/ai-avatar/v2/pro'),
  ('endpoint.talking.tts', NULL, NULL, 'fal-ai/kokoro/american-english')
ON CONFLICT (key) DO UPDATE SET
  credits = EXCLUDED.credits,
  unit_cost = EXCLUDED.unit_cost,
  text_value = EXCLUDED.text_value;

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
  v_has_refs boolean := false;
  v_orientation text := COALESCE(p_request->>'characterOrientation', '');
  v_script text := btrim(COALESCE(p_request->>'script', ''));
  v_chars integer;
  v_estimate integer;
  v_char_max integer;
BEGIN
  IF v_job = 'ad_copy' THEN
    RETURN jsonb_build_object('ok', true, 'credits', 0, 'estimatedCost', 0, 'endpoint', NULL, 'mode', 'copy', 'tier', NULL, 'duration', NULL, 'resolution', NULL, 'width', 0, 'height', 0, 'quantity', 1);
  END IF;

  IF v_job = 'character_image' OR COALESCE(p_request->>'mode', '') = 'character_image' THEN
    IF p_plan NOT IN ('free', 'starter', 'pro')
       OR v_tier NOT IN ('good', 'better', 'best')
       OR (p_plan = 'free' AND v_tier <> 'good')
       OR (p_plan = 'starter' AND v_tier = 'best') THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'not_allowed',
        'message', CASE WHEN v_tier = 'best' THEN 'Best is available on Pro.' ELSE 'That quality is not available on this plan.' END
      );
    END IF;

    v_has_refs := v_images > 0
      OR lower(COALESCE(p_request->>'source', '')) IN ('upload', 'library', 'references', 'edit');

    IF v_has_refs THEN
      v_width := 1024;
      v_height := 1024;
      IF COALESCE(p_request->>'width', '') ~ '^[0-9]+$' THEN
        v_width := (p_request->>'width')::integer;
      END IF;
      IF COALESCE(p_request->>'height', '') ~ '^[0-9]+$' THEN
        v_height := (p_request->>'height')::integer;
      END IF;
      v_width := LEAST(2048, GREATEST(256, v_width));
      v_height := LEAST(2048, GREATEST(256, v_height));
      SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config
      WHERE key = 'character_image.' || v_tier;
      SELECT text_value INTO v_endpoint FROM private.credit_config
      WHERE key = 'endpoint.character_image.edit.' || v_tier;
    ELSE
      v_width := 1280;
      v_height := 720;
      SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config
      WHERE key = 'character_image.' || v_tier;
      SELECT text_value INTO v_endpoint FROM private.credit_config
      WHERE key = 'endpoint.character_image.text';
    END IF;

    IF v_rate IS NULL OR v_endpoint IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That choice is not priced.');
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'credits', v_rate,
      'estimatedCost', round(COALESCE(v_unit, 0), 4),
      'endpoint', v_endpoint,
      'mode', 'character_image',
      'tier', v_tier,
      'duration', NULL,
      'resolution', NULL,
      'width', v_width,
      'height', v_height,
      'quantity', 1
    );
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

  IF COALESCE(p_request->>'mode', '') = 'talking' THEN
    IF p_plan IS DISTINCT FROM 'starter' AND p_plan IS DISTINCT FROM 'pro' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Talking UGC videos start on Starter.');
    END IF;
    IF v_tier NOT IN ('better', 'best') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Talking uses Better or Best.');
    END IF;
    IF p_plan = 'starter' AND v_tier = 'best' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Best is available on Pro.');
    END IF;
    IF v_resolution NOT IN ('480p', '720p') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That resolution is not available on this plan.');
    END IF;
    v_chars := char_length(v_script);
    v_char_max := CASE WHEN p_plan = 'starter' THEN 225 ELSE 450 END;
    IF v_chars > v_char_max THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That script is longer than this plan allows.');
    END IF;
    IF COALESCE(p_request->>'duration', '') !~ '^[0-9]+(\.[0-9]+)?$' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'invalid',
        'message', CASE WHEN v_chars > 0 THEN 'That script does not match the selected length.' ELSE 'That audio is too short.' END
      );
    END IF;
    v_duration := round((p_request->>'duration')::numeric)::integer;
    IF v_chars > 0 THEN
      v_estimate := ceil(v_chars::numeric / 15)::integer;
      IF v_estimate < 1 THEN v_estimate := 1; END IF;
      IF v_duration <> v_estimate THEN
        RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'That script does not match the selected length.');
      END IF;
    ELSIF v_duration < 1 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'That audio is too short.');
    END IF;
    v_max := CASE WHEN p_plan = 'starter' THEN 15 ELSE 30 END;
    IF v_duration > v_max THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That length is longer than this plan allows.');
    END IF;
    SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config
    WHERE key = 'video.talking.' || v_tier || '.' || CASE WHEN v_resolution = '720p' THEN '720' ELSE '480' END;
    SELECT text_value INTO v_endpoint FROM private.credit_config
    WHERE key = 'endpoint.talking.' || v_tier;
    IF v_rate IS NULL OR v_endpoint IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That choice is not priced.');
    END IF;
    v_credits := v_rate * v_duration;
    v_cost := round(COALESCE(v_unit, 0) * v_duration, 4);
    RETURN jsonb_build_object(
      'ok', true,
      'credits', v_credits,
      'estimatedCost', v_cost,
      'endpoint', v_endpoint,
      'mode', 'talking',
      'tier', v_tier,
      'duration', v_duration,
      'resolution', v_resolution,
      'width', 0,
      'height', 0,
      'quantity', 1
    );
  END IF;

  IF COALESCE(p_request->>'mode', '') = 'motion' THEN
    IF p_plan IS DISTINCT FROM 'starter' AND p_plan IS DISTINCT FROM 'pro' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Copy motion is available on Starter.');
    END IF;
    IF v_tier = 'good' OR v_tier NOT IN ('better', 'best') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Copy motion uses Better or Best.');
    END IF;
    IF p_plan = 'starter' AND v_tier = 'best' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'Best is available on Pro.');
    END IF;
    IF v_orientation NOT IN ('image', 'video') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'Choose how the motion should follow the reference.');
    END IF;
    IF v_resolution NOT IN ('480p', '720p') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That resolution is not available on this plan.');
    END IF;
    IF COALESCE(p_request->>'duration', '') !~ '^[0-9]+(\.[0-9]+)?$' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'That reference video is too short.');
    END IF;
    v_duration := round((p_request->>'duration')::numeric)::integer;
    IF v_duration < 1 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'That reference video is too short.');
    END IF;
    v_max := CASE
      WHEN p_plan = 'starter' THEN 8
      WHEN v_orientation = 'image' THEN 10
      ELSE 30
    END;
    IF v_duration > v_max THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That length is longer than this plan allows.');
    END IF;
    SELECT credits, unit_cost INTO v_rate, v_unit FROM private.credit_config
    WHERE key = 'video.motion.' || v_tier || '.' || CASE WHEN v_resolution = '720p' THEN '720' ELSE '480' END;
    SELECT text_value INTO v_endpoint FROM private.credit_config
    WHERE key = 'endpoint.motion.' || v_tier;
    IF v_rate IS NULL OR v_endpoint IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed', 'message', 'That choice is not priced.');
    END IF;
    v_credits := v_rate * v_duration;
    v_cost := round(COALESCE(v_unit, 0) * v_duration, 4);
    RETURN jsonb_build_object(
      'ok', true,
      'credits', v_credits,
      'estimatedCost', v_cost,
      'endpoint', v_endpoint,
      'mode', 'motion',
      'tier', v_tier,
      'duration', v_duration,
      'resolution', v_resolution,
      'width', 0,
      'height', 0,
      'quantity', 1
    );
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

REVOKE ALL ON FUNCTION private.quote_request(text, jsonb) FROM PUBLIC, anon, authenticated;
