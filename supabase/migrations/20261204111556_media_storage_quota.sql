-- Per-plan quota for the private media-library bucket.
-- Free 5 GB, Starter 15 GB, Pro 50 GB. Sizes are binary (1024^3),
-- the same numbers as MEDIA_STORAGE_BYTES in lockedPlan.ts.
--
-- Usage is the sum of storage.objects.metadata ->> 'size' for objects
-- whose name starts with {user id}/ in the media-library bucket.
-- A BEFORE INSERT/UPDATE trigger rejects a write that would pass the quota.
-- Existing media-library policies are left in place.
-- Authenticated reads of the caller's own usage go through public.media_storage().
-- Service role may pass p_user_id. Apply this migration before redeploying
-- generate-ad-image, generate-ad-video, and generate-ideogram.

CREATE OR REPLACE FUNCTION private.storage_object_bytes(p_metadata jsonb)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path = private, public
AS $$
  SELECT CASE
    WHEN COALESCE(p_metadata->>'size', '') ~ '^[0-9]+$' THEN (p_metadata->>'size')::bigint
    ELSE 0
  END;
$$;

CREATE OR REPLACE FUNCTION private.media_storage_quota_bytes(p_user_id uuid)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_plan text := private.mapped_plan(p_user_id);
BEGIN
  IF v_plan = 'pro' THEN
    RETURN 53687091200;
  END IF;
  IF v_plan = 'starter' THEN
    RETURN 16106127360;
  END IF;
  RETURN 5368709120;
END;
$$;

CREATE OR REPLACE FUNCTION private.media_storage_used_bytes(p_user_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public, storage
AS $$
  SELECT COALESCE(SUM(private.storage_object_bytes(metadata)), 0)::bigint
  FROM storage.objects
  WHERE bucket_id = 'media-library'
    AND name LIKE (p_user_id::text || '/%');
$$;

CREATE OR REPLACE FUNCTION private.enforce_media_library_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public, storage
AS $$
DECLARE
  v_folder text;
  v_user uuid;
  v_size bigint;
  v_used bigint;
  v_quota bigint;
  v_previous bigint := 0;
BEGIN
  IF NEW.bucket_id IS DISTINCT FROM 'media-library' THEN
    RETURN NEW;
  END IF;

  v_folder := split_part(NEW.name, '/', 1);
  IF v_folder !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN NEW;
  END IF;
  v_user := v_folder::uuid;
  v_size := private.storage_object_bytes(NEW.metadata);

  IF TG_OP = 'UPDATE' THEN
    v_previous := private.storage_object_bytes(OLD.metadata);
    IF OLD.bucket_id IS NOT DISTINCT FROM 'media-library'
      AND split_part(OLD.name, '/', 1) = v_user::text
      AND v_size <= v_previous THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('media-library:' || v_user::text, 0));
  v_used := private.media_storage_used_bytes(v_user);
  IF TG_OP = 'UPDATE'
    AND OLD.bucket_id IS NOT DISTINCT FROM 'media-library'
    AND split_part(OLD.name, '/', 1) = v_user::text THEN
    v_used := GREATEST(0, v_used - v_previous);
  END IF;
  v_quota := private.media_storage_quota_bytes(v_user);
  IF v_used + v_size > v_quota THEN
    RAISE EXCEPTION 'storage_full' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS media_library_storage_quota ON storage.objects;
CREATE TRIGGER media_library_storage_quota
  BEFORE INSERT OR UPDATE OF metadata ON storage.objects
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_media_library_quota();

CREATE OR REPLACE FUNCTION public.media_storage(p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public, storage
AS $$
DECLARE
  v_uid uuid;
  v_plan text;
  v_used bigint;
  v_quota bigint;
BEGIN
  IF private.is_service() THEN
    v_uid := COALESCE(p_user_id, (SELECT auth.uid()));
  ELSE
    v_uid := (SELECT auth.uid());
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  v_plan := private.mapped_plan(v_uid);
  v_used := private.media_storage_used_bytes(v_uid);
  v_quota := private.media_storage_quota_bytes(v_uid);
  RETURN jsonb_build_object(
    'plan', v_plan,
    'usedBytes', v_used,
    'quotaBytes', v_quota,
    'full', v_used >= v_quota
  );
END;
$$;

REVOKE ALL ON FUNCTION private.storage_object_bytes(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.media_storage_quota_bytes(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.media_storage_used_bytes(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.enforce_media_library_quota() FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.media_storage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.media_storage(uuid) TO authenticated, service_role;

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['authenticated', 'service_role', 'supabase_storage_admin']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION private.enforce_media_library_quota() TO %I', role_name);
    END IF;
  END LOOP;
END $$;
