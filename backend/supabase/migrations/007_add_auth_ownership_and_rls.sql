-- BriefReady: Multi-user accounts + strict per-user data isolation
--
-- Apply AFTER 006_add_gemini_interactions.sql.
-- Safe to re-run (idempotent guards on every object).
--
-- Ownership model
--   briefs.owner_user_id  -> auth.users.id of the freelancer who owns the record
--   interview_sessions    -> inherit ownership through interview_sessions.brief_id
--
-- The backend connects with the service_role key, which bypasses RLS, and
-- therefore ALSO filters every query by the verified auth user id. The RLS
-- policies below are defense in depth for any client that reaches PostgREST
-- directly with a freelancer's access token. They are not the only isolation
-- layer, and service_role must never be exposed to the browser.

-- 1. Account ownership column -------------------------------------------------
ALTER TABLE public.briefs
  ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Legacy per-browser workspace tokens are no longer issued. Pre-existing rows
-- keep their hash for auditability but are unreachable without an owning
-- account, which is the conservative outcome (no silent ownership reassignment).
ALTER TABLE public.briefs
  ALTER COLUMN owner_token_hash DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_briefs_owner_user_created
  ON public.briefs (owner_user_id, created_at DESC);

-- Every brief must carry at least one ownership reference.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_briefs_has_owner'
  ) THEN
    ALTER TABLE public.briefs
      ADD CONSTRAINT chk_briefs_has_owner
      CHECK (owner_user_id IS NOT NULL OR owner_token_hash IS NOT NULL);
  END IF;
END
$$;

-- 2. Row Level Security for authenticated freelancers -------------------------
ALTER TABLE public.briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS briefs_owner_select ON public.briefs;
CREATE POLICY briefs_owner_select ON public.briefs
  FOR SELECT TO authenticated
  USING (owner_user_id = auth.uid());

DROP POLICY IF EXISTS briefs_owner_insert ON public.briefs;
CREATE POLICY briefs_owner_insert ON public.briefs
  FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = auth.uid());

DROP POLICY IF EXISTS briefs_owner_update ON public.briefs;
CREATE POLICY briefs_owner_update ON public.briefs
  FOR UPDATE TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());

DROP POLICY IF EXISTS briefs_owner_delete ON public.briefs;
CREATE POLICY briefs_owner_delete ON public.briefs
  FOR DELETE TO authenticated
  USING (owner_user_id = auth.uid());

-- Interview sessions are owned transitively by the brief's owner.
DROP POLICY IF EXISTS interview_sessions_owner_select ON public.interview_sessions;
CREATE POLICY interview_sessions_owner_select ON public.interview_sessions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.briefs b
      WHERE b.id = interview_sessions.brief_id
        AND b.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS interview_sessions_owner_insert ON public.interview_sessions;
CREATE POLICY interview_sessions_owner_insert ON public.interview_sessions
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.briefs b
      WHERE b.id = interview_sessions.brief_id
        AND b.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS interview_sessions_owner_update ON public.interview_sessions;
CREATE POLICY interview_sessions_owner_update ON public.interview_sessions
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.briefs b
      WHERE b.id = interview_sessions.brief_id
        AND b.owner_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.briefs b
      WHERE b.id = interview_sessions.brief_id
        AND b.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS interview_sessions_owner_delete ON public.interview_sessions;
CREATE POLICY interview_sessions_owner_delete ON public.interview_sessions
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.briefs b
      WHERE b.id = interview_sessions.brief_id
        AND b.owner_user_id = auth.uid()
    )
  );

-- 3. Privileges ---------------------------------------------------------------
-- Anonymous role: no table access at all. Clients reach an interview only
-- through the backend, which exchanges the unguessable interview token for the
-- minimum public view (never the freelancer workspace).
REVOKE ALL ON public.briefs FROM anon;
REVOKE ALL ON public.interview_sessions FROM anon;

-- Authenticated role: table privileges, constrained by the policies above.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.briefs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.interview_sessions TO authenticated;

-- No ownership transfer: ownership columns can only be set to the caller.
CREATE OR REPLACE FUNCTION public.briefs_enforce_owner_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    RAISE EXCEPTION 'briefs.owner_user_id is immutable; ownership cannot be transferred';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_briefs_owner_immutable ON public.briefs;
CREATE TRIGGER trg_briefs_owner_immutable
  BEFORE UPDATE ON public.briefs
  FOR EACH ROW EXECUTE FUNCTION public.briefs_enforce_owner_immutable();

-- 4. Verification queries (run manually, results are not data changes) --------
-- a) No rows without an owner:
--    SELECT count(*) FROM public.briefs WHERE owner_user_id IS NULL;
--    (Should be 0 once legacy anonymous rows are archived/removed.)
-- b) RLS is enabled on both tables:
--    SELECT relname, relrowsecurity FROM pg_class
--     WHERE relname IN ('briefs', 'interview_sessions');
-- c) Policies exist:
--    SELECT tablename, policyname, cmd FROM pg_policies
--     WHERE tablename IN ('briefs', 'interview_sessions') ORDER BY tablename, policyname;
