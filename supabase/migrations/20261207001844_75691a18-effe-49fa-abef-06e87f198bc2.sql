ALTER TABLE private.credit_ledger ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT SELECT (id, user_id, job, tier, mode, duration_seconds, resolution, width, height, credits, status, prompt, created_at, result, error, hidden_at)
  ON private.credit_ledger TO authenticated;
GRANT UPDATE (hidden_at) ON private.credit_ledger TO authenticated;

CREATE POLICY "Authenticated users read their own generation history"
  ON private.credit_ledger
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Authenticated users hide their own generations"
  ON private.credit_ledger
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

ALTER FUNCTION public.generation_history(text, integer, timestamptz) SECURITY INVOKER;
ALTER FUNCTION public.hide_generation(uuid) SECURITY INVOKER;