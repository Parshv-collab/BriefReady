-- BriefReady: Initial briefs table schema for Supabase PostgreSQL
-- Run this migration in the Supabase SQL Editor or via Supabase CLI.

CREATE TABLE IF NOT EXISTS public.briefs (
  id UUID PRIMARY KEY,
  owner_token_hash TEXT NOT NULL,
  client_label TEXT,
  original_request TEXT NOT NULL,
  intake_context JSONB NOT NULL,
  findings JSONB NOT NULL,
  clarification_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  clarification_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  clarified_facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  follow_up_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  editable_brief JSONB NOT NULL,
  outcome_notes TEXT,
  outcome_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for fast ownership-scoped lookups and workspace history listing
CREATE INDEX IF NOT EXISTS idx_briefs_owner_created
  ON public.briefs (owner_token_hash, created_at DESC);

-- Enable Row Level Security; backend accesses via service_role key only
ALTER TABLE public.briefs ENABLE ROW LEVEL SECURITY;
