-- 008_create_users_table.sql
-- Custom users table for self-managed authentication.
-- Applied AFTER 007_add_auth_ownership_and_rls.sql.
--
-- This table stores user credentials for the custom auth system.
-- Supabase Auth is removed; all auth is handled via this table and argon2 hashing.

-- 1. Users table
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Enable RLS
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

-- 3. Since the backend always connects with service_role key, policies
--    grant service_role full access and deny direct anon/authenticated access.
--    There is no auth.uid() because Supabase Auth is removed.
CREATE POLICY "Only service_role can access users" ON public.users
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- Deny access for all other roles (anon and authenticated).
-- This is implicit: if no policy exists for a role, access is denied.
-- The service_role bypasses RLS by default.

-- 4. Index for lookups by email
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (email);

-- 5. Comment
COMMENT ON TABLE public.users IS 'Custom user records for self-managed authentication with argon2 password hashing.';
