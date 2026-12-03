-- Ensure the private, owner-scoped `media-library` storage bucket exists
-- alongside its storage.objects RLS policies (used by Media Library, Visual
-- Editor, CreateAd, and Ad Studio attachments).

INSERT INTO storage.buckets (id, name, public)
VALUES ('media-library', 'media-library', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "media-library public read" ON storage.objects;
DROP POLICY IF EXISTS "media-library owner read" ON storage.objects;
DROP POLICY IF EXISTS "media-library user upload" ON storage.objects;
DROP POLICY IF EXISTS "media-library user update" ON storage.objects;
DROP POLICY IF EXISTS "media-library user delete" ON storage.objects;

CREATE POLICY "media-library owner read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'media-library' AND (SELECT auth.uid())::text = (storage.foldername(name))[1]);

CREATE POLICY "media-library user upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'media-library' AND (SELECT auth.uid())::text = (storage.foldername(name))[1]);

CREATE POLICY "media-library user update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'media-library' AND (SELECT auth.uid())::text = (storage.foldername(name))[1]);

CREATE POLICY "media-library user delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'media-library' AND (SELECT auth.uid())::text = (storage.foldername(name))[1]);
