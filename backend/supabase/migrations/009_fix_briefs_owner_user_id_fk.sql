-- 009_fix_briefs_owner_user_id_fk.sql
-- Point briefs.owner_user_id at public.users(id) (custom auth) instead of auth.users(id).
-- Supabase Auth is removed from the app; custom auth users live in public.users (migration 008).

-- 1. Drop the FK to auth.users (Supabase Auth is removed from the app).
ALTER TABLE public.briefs
  DROP CONSTRAINT IF EXISTS briefs_owner_user_id_fkey;

-- 2. Re-add the FK pointing at the custom users table.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'briefs_owner_user_id_fkey'
  ) THEN
    ALTER TABLE public.briefs
      ADD CONSTRAINT briefs_owner_user_id_fkey
      FOREIGN KEY (owner_user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;
END
$$;
