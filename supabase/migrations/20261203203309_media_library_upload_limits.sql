-- Size and type limits for the private `media-library` bucket.
--
-- Inserts the bucket when it is missing, and updates it when a row already
-- exists (including a bucket created by hand in the dashboard). Safe to run
-- more than once.
--
-- Supabase also enforces a project-wide upload limit, and that global cap
-- wins over this bucket limit. On the Free plan the global cap is 50 MB, so
-- the bucket limit is the same 50 MB (52,428,800 bytes = 50 × 1024 × 1024).
-- A higher bucket limit would still be rejected by the platform on Free.
-- The app's client-side check uses this same 50 MB ceiling.
--
-- Wildcards keep SVG logos (image/svg+xml) and audio uploads working.
-- image/*, video/*, and audio/* are the only types this bucket accepts.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'media-library',
  'media-library',
  false,
  52428800,
  ARRAY['image/*', 'video/*', 'audio/*']
)
ON CONFLICT (id) DO UPDATE
SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
