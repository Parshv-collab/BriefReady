-- BriefReady: Phase 1 Gemini Integration — Separate Developer & Client Interaction Tracking
ALTER TABLE public.briefs
  ADD COLUMN IF NOT EXISTS developer_interaction_id TEXT,
  ADD COLUMN IF NOT EXISTS developer_history JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.interview_sessions
  ADD COLUMN IF NOT EXISTS client_interaction_id TEXT,
  ADD COLUMN IF NOT EXISTS handover_context JSONB,
  ADD COLUMN IF NOT EXISTS conversation_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS interaction_created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS interaction_recovered_count INTEGER NOT NULL DEFAULT 0;
