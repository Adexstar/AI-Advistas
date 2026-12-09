-- Characters and character stills (phase 1).
-- The owner applies this with: supabase db push
-- Then deploy the generate-character Edge Function.
-- Do not deploy from this migration.
--
-- Storage: portraits and sheets live at {user id}/characters/{character id}/...
-- in the private media-library bucket. Owner policies key off the first folder
-- (the user id), and private.enforce_media_library_quota sums every object
-- under {user id}/, so these paths are already covered. They count toward the
-- existing 5 / 15 / 50 GB quota.

INSERT INTO private.credit_config (key, credits, unit_cost, text_value) VALUES
  ('character_limit.free', 1, NULL, NULL),
  ('character_limit.starter', 3, NULL, NULL),
  ('character_limit.pro', 10, NULL, NULL),
  ('character_image.good', 4, 0, NULL),
  ('character_image.better', 6, 0, NULL),
  ('character_image.best', 11, 0, NULL),
  ('endpoint.character_image.text', NULL, NULL, 'fal-ai/nano-banana-2'),
  ('endpoint.character_image.edit.good', NULL, NULL, 'fal-ai/flux-2/edit'),
  ('endpoint.character_image.edit.better', NULL, NULL, 'fal-ai/bytedance/seedream/v4.5/edit'),
  ('endpoint.character_image.edit.best', NULL, NULL, 'fal-ai/nano-banana-2/edit')
ON CONFLICT (key) DO UPDATE
SET credits = EXCLUDED.credits, unit_cost = EXCLUDED.unit_cost, text_value = EXCLUDED.text_value;

CREATE TABLE IF NOT EXISTS public.characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brand_label text,
  name text NOT NULL,
  kind text NOT NULL,
  portrait_path text NOT NULL,
  reference_paths text[] NOT NULL DEFAULT '{}',
  voice_id text,
  identity_notes text,
  consent jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  hidden_at timestamptz,
  CONSTRAINT characters_kind_check CHECK (kind IN ('person', 'mascot', 'product')),
  CONSTRAINT characters_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT characters_brand_label_check CHECK (brand_label IS NULL OR char_length(btrim(brand_label)) BETWEEN 1 AND 120),
  CONSTRAINT characters_notes_check CHECK (identity_notes IS NULL OR char_length(identity_notes) <= 800),
  CONSTRAINT characters_portrait_check CHECK (char_length(btrim(portrait_path)) BETWEEN 1 AND 500),
  CONSTRAINT characters_consent_check CHECK (
    jsonb_typeof(consent) = 'object'
    AND (
      NOT (consent ? 'source')
      OR consent->>'source' IN ('generated', 'uploaded_self', 'uploaded_consented')
    )
    AND (
      NOT (consent ? 'confirmed')
      OR jsonb_typeof(consent->'confirmed') = 'boolean'
    )
  )
);

CREATE INDEX IF NOT EXISTS characters_user_id_idx ON public.characters (user_id);
CREATE INDEX IF NOT EXISTS characters_user_active_idx ON public.characters (user_id) WHERE hidden_at IS NULL;

ALTER TABLE public.characters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.characters FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.characters TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.characters TO service_role;

DROP POLICY IF EXISTS "Users read own characters" ON public.characters;
DROP POLICY IF EXISTS "Users insert own characters" ON public.characters;
DROP POLICY IF EXISTS "Users update own characters" ON public.characters;
DROP POLICY IF EXISTS "Users delete own characters" ON public.characters;

CREATE POLICY "Users read own characters"
  ON public.characters FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users insert own characters"
  ON public.characters FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users update own characters"
  ON public.characters FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users delete own characters"
  ON public.characters FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION private.enforce_character_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_plan text;
  v_limit integer;
  v_count integer;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'You cannot reassign a character.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.portrait_path NOT LIKE NEW.user_id::text || '/%' OR position('..' in NEW.portrait_path) > 0 THEN
    RAISE EXCEPTION 'Character photos must stay in your library.' USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(NEW.reference_paths) AS ref(path)
    WHERE path IS NULL
      OR path NOT LIKE NEW.user_id::text || '/%'
      OR position('..' in path) > 0
  ) THEN
    RAISE EXCEPTION 'Character photos must stay in your library.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.kind = 'person'
     AND COALESCE(NEW.consent->>'source', '') IN ('uploaded_self', 'uploaded_consented')
     AND COALESCE(NEW.consent->>'confirmed', '') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Confirm this photo is you, or that the person agreed to appear.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.hidden_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.hidden_at IS NULL THEN
    RETURN NEW;
  END IF;

  v_plan := private.mapped_plan(NEW.user_id);
  SELECT credits INTO v_limit
  FROM private.credit_config
  WHERE key = 'character_limit.' || v_plan;
  IF v_limit IS NULL THEN
    v_limit := CASE v_plan WHEN 'pro' THEN 10 WHEN 'starter' THEN 3 ELSE 1 END;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('characters:' || NEW.user_id::text, 0));

  SELECT count(*) INTO v_count
  FROM public.characters
  WHERE user_id = NEW.user_id
    AND hidden_at IS NULL
    AND id IS DISTINCT FROM NEW.id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'This plan includes % active characters.', v_limit
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_character_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS characters_enforce_limit ON public.characters;
CREATE TRIGGER characters_enforce_limit
  BEFORE INSERT OR UPDATE ON public.characters
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_character_limit();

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

-- Character stills use the same 10 minute limit as other images.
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
  IF NOT EXISTS (
    SELECT 1
    FROM private.credit_ledger
    WHERE status = 'pending'
      AND (p_user_id IS NULL OR user_id = p_user_id)
      AND (
        (provider_job_id IS NULL AND created_at <= now() - interval '5 minutes')
        OR (job IN ('image', 'character_image') AND created_at <= now() - interval '10 minutes')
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
        OR (job IN ('image', 'character_image') AND created_at <= now() - interval '10 minutes')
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
    AND ledger.job IN ('image', 'video', 'character_image')
    AND ledger.hidden_at IS NULL
    AND (p_kind IS NULL OR ledger.job = p_kind)
    AND (p_before IS NULL OR ledger.created_at < p_before)
  ORDER BY ledger.created_at DESC
  LIMIT least(greatest(p_limit, 1), 50);
END;
$$;

REVOKE ALL ON FUNCTION public.generation_history(text, integer, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generation_history(text, integer, timestamptz) TO authenticated;
