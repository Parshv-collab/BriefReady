-- BriefReady: Add structured project outcomes, rejection insights, brief review timestamp, and link open tracking
ALTER TABLE public.briefs
  ADD COLUMN IF NOT EXISTS outcome_status TEXT
    CHECK (outcome_status IN ('converted', 'rejected')),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT
    CHECK (rejection_reason IN (
      'budget_disagreement',
      'timeline_disagreement',
      'chose_another_provider',
      'requirements_unsuitable',
      'stopped_responding',
      'other'
    )),
  ADD COLUMN IF NOT EXISTS rejection_note TEXT,
  ADD COLUMN IF NOT EXISTS brief_reviewed_at TIMESTAMPTZ;

ALTER TABLE public.interview_sessions
  ADD COLUMN IF NOT EXISTS first_opened_at TIMESTAMPTZ;
