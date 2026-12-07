-- BriefReady: Add optimistic concurrency control version column
ALTER TABLE public.briefs
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
