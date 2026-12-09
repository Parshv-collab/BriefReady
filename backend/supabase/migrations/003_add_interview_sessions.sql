-- BriefReady: Add shareable client interview sessions table
CREATE TABLE IF NOT EXISTS public.interview_sessions (
  id UUID PRIMARY KEY,
  brief_id UUID NOT NULL REFERENCES public.briefs(id) ON DELETE CASCADE,
  interview_token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'needs_freelancer_review', 'closed')),
  current_question JSONB,
  turns JSONB NOT NULL DEFAULT '[]'::jsonb,
  report JSONB,
  last_submission JSONB,
  version INTEGER NOT NULL DEFAULT 1,
  max_turns INTEGER NOT NULL DEFAULT 12,
  expires_at TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interview_sessions_brief_created
  ON public.interview_sessions (brief_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_interview_sessions_token_hash
  ON public.interview_sessions (interview_token_hash);

ALTER TABLE public.interview_sessions ENABLE ROW LEVEL SECURITY;
