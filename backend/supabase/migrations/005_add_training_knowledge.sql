-- BriefReady: Phase 2 — Isolated AI Training & Shared Knowledge Library (Complete Final)
-- Private backend-only tables (service_role only, non-owner, no TRUNCATE).

-- 0. System Control Flags
CREATE TABLE IF NOT EXISTS public.training_system_controls (
  control_key TEXT PRIMARY KEY CHECK (control_key IN ('training_writes_enabled', 'knowledge_retrieval_enabled')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.training_system_controls (control_key, enabled)
VALUES
  ('training_writes_enabled', TRUE),
  ('knowledge_retrieval_enabled', TRUE)
ON CONFLICT (control_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.enforce_training_writes_enabled()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  writes_enabled BOOLEAN;
BEGIN
  SELECT enabled INTO writes_enabled
  FROM public.training_system_controls
  WHERE control_key = 'training_writes_enabled';

  IF writes_enabled IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Training writes (%) are disabled via training_system_controls', TG_OP;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  ELSIF TG_OP = 'TRUNCATE' THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- 1. Training Batches
CREATE TABLE IF NOT EXISTS public.training_batches (
  id UUID PRIMARY KEY,
  batch_code TEXT NOT NULL UNIQUE CHECK (length(trim(batch_code)) >= 3),
  purpose TEXT NOT NULL
    CHECK (purpose IN ('initial_benchmark', 'adaptive_weakness', 'fresh_holdout')),
  generation_strategy JSONB NOT NULL DEFAULT '{}'::jsonb,
  target_weaknesses JSONB NOT NULL DEFAULT '[]'::jsonb,
  schema_version INTEGER NOT NULL DEFAULT 2 CHECK (schema_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Synthetic Training & Unseen Evaluation Projects
CREATE TABLE IF NOT EXISTS public.training_projects (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES public.training_batches(id) ON DELETE RESTRICT,
  schema_version INTEGER NOT NULL DEFAULT 2 CHECK (schema_version >= 1),
  split TEXT NOT NULL CHECK (split IN ('train', 'unseen_eval')),
  holdout_cohort TEXT NOT NULL DEFAULT 'v1' CHECK (length(trim(holdout_cohort)) >= 1),
  archetype TEXT NOT NULL CHECK (length(trim(archetype)) >= 2),
  behaviour_tags TEXT[] NOT NULL DEFAULT '{}',
  client_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  original_request TEXT NOT NULL CHECK (length(trim(original_request)) >= 10),
  intake_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  simulated_turns JSONB NOT NULL DEFAULT '[]'::jsonb,
  expected_output JSONB NOT NULL,
  validation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending', 'validated', 'rejected', 'needs_revision')),
  validator_notes JSONB,
  frozen_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helper: validate all 6 evaluation dimension scores in [0, 100]
CREATE OR REPLACE FUNCTION public.is_valid_dimension_scores(scores JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  required_keys TEXT[] := ARRAY[
    'evidence_grounding',
    'ambiguity_handling',
    'requirement_completeness',
    'ba_recommendation_quality',
    'deduplication_consistency',
    'interview_question_quality'
  ];
  k TEXT;
  val NUMERIC;
BEGIN
  IF scores IS NULL OR jsonb_typeof(scores) <> 'object' THEN
    RETURN FALSE;
  END IF;
  FOREACH k IN ARRAY required_keys LOOP
    IF NOT (scores ? k) OR jsonb_typeof(scores -> k) <> 'number' THEN
      RETURN FALSE;
    END IF;
    val := (scores ->> k)::NUMERIC;
    IF val < 0 OR val > 100 THEN
      RETURN FALSE;
    END IF;
  END LOOP;
  RETURN TRUE;
END;
$$;

-- Helper: validate persisted per-turn conversational reasoning evaluations
CREATE OR REPLACE FUNCTION public.is_valid_turn_evaluations(turns JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  elem JSONB;
  valid_actions TEXT[] := ARRAY['ask', 'clarify', 'confirm', 'recommend', 'complete'];
  score_keys TEXT[] := ARRAY[
    'necessity_score',
    'gap_priority_score',
    'client_adaptation_score',
    'non_repetition_score',
    'information_gain_score'
  ];
  sk TEXT;
  val NUMERIC;
BEGIN
  IF turns IS NULL OR jsonb_typeof(turns) <> 'array' THEN
    RETURN FALSE;
  END IF;
  IF jsonb_array_length(turns) < 1 THEN
    RETURN FALSE;
  END IF;

  FOR elem IN SELECT * FROM jsonb_array_elements(turns) LOOP
    IF jsonb_typeof(elem) <> 'object' THEN
      RETURN FALSE;
    END IF;
    IF NOT (elem ? 'turn_number')
       OR jsonb_typeof(elem -> 'turn_number') <> 'number'
       OR (elem ->> 'turn_number')::NUMERIC < 1
       OR (elem ->> 'turn_number')::NUMERIC <> trunc((elem ->> 'turn_number')::NUMERIC)
    THEN
      RETURN FALSE;
    END IF;
    IF NOT (elem ? 'expected_action')
       OR jsonb_typeof(elem -> 'expected_action') <> 'string'
       OR NOT ((elem ->> 'expected_action') = ANY(valid_actions))
    THEN
      RETURN FALSE;
    END IF;
    IF NOT (elem ? 'actual_action')
       OR jsonb_typeof(elem -> 'actual_action') <> 'string'
       OR NOT ((elem ->> 'actual_action') = ANY(valid_actions))
    THEN
      RETURN FALSE;
    END IF;
    IF NOT (elem ? 'decision_appropriate')
       OR jsonb_typeof(elem -> 'decision_appropriate') <> 'boolean'
    THEN
      RETURN FALSE;
    END IF;
    IF NOT (elem ? 'reasoning_note')
       OR jsonb_typeof(elem -> 'reasoning_note') <> 'string'
       OR length(trim(elem ->> 'reasoning_note')) < 3
    THEN
      RETURN FALSE;
    END IF;
    FOREACH sk IN ARRAY score_keys LOOP
      IF NOT (elem ? sk) OR jsonb_typeof(elem -> sk) <> 'number' THEN
        RETURN FALSE;
      END IF;
      val := (elem ->> sk)::NUMERIC;
      IF val < 0 OR val > 100 THEN
        RETURN FALSE;
      END IF;
    END LOOP;
  END LOOP;
  RETURN TRUE;
END;
$$;

-- 3. Evaluation Runs (append-only, repeatable across model/prompt/knowledge versions)
CREATE TABLE IF NOT EXISTS public.training_evaluations (
  id UUID PRIMARY KEY,
  training_project_id UUID NOT NULL REFERENCES public.training_projects(id) ON DELETE RESTRICT,
  run_id TEXT NOT NULL CHECK (length(trim(run_id)) >= 1),
  mode TEXT NOT NULL CHECK (mode IN ('baseline', 'rag', 'finetuned')),
  model_name TEXT NOT NULL CHECK (length(trim(model_name)) >= 1),
  prompt_version TEXT NOT NULL CHECK (length(trim(prompt_version)) >= 1),
  knowledge_snapshot_version TEXT,
  trainee_output JSONB NOT NULL,
  dimension_scores JSONB NOT NULL CHECK (public.is_valid_dimension_scores(dimension_scores)),
  turn_evaluations JSONB NOT NULL CHECK (public.is_valid_turn_evaluations(turn_evaluations)),
  ba_quality_score NUMERIC(5,2) NOT NULL
    CHECK (ba_quality_score >= 0 AND ba_quality_score <= 100),
  critical_failures TEXT[] NOT NULL DEFAULT '{}',
  passed BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_training_eval_id_project UNIQUE (id, training_project_id),
  CONSTRAINT chk_no_pass_with_critical_failures
    CHECK (NOT (passed = TRUE AND COALESCE(array_length(critical_failures, 1), 0) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_training_eval_identity
  ON public.training_evaluations (
    training_project_id,
    run_id,
    mode,
    model_name,
    prompt_version,
    COALESCE(knowledge_snapshot_version, '')
  );

-- 4. Shared Knowledge Library (permanently immutable after first_activated_at IS NOT NULL)
CREATE TABLE IF NOT EXISTS public.knowledge_lessons (
  id UUID PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 2 CHECK (schema_version >= 1),
  lesson_version INTEGER NOT NULL DEFAULT 1 CHECK (lesson_version >= 1),
  scope TEXT NOT NULL CHECK (scope IN ('general', 'domain')),
  domain_tags TEXT[] NOT NULL DEFAULT '{}',
  pattern_type TEXT NOT NULL CHECK (length(trim(pattern_type)) >= 2),
  trigger_summary TEXT NOT NULL CHECK (length(trim(trigger_summary)) >= 5),
  lesson_guidance TEXT NOT NULL CHECK (length(trim(lesson_guidance)) >= 5),
  validated_example JSONB,
  source_batch_id UUID REFERENCES public.training_batches(id) ON DELETE RESTRICT,
  source_split TEXT NOT NULL DEFAULT 'train' CHECK (source_split = 'train'),
  validation_score NUMERIC(5,2) NOT NULL
    CHECK (validation_score >= 0 AND validation_score <= 100),
  independent_validation JSONB,
  fts_vector TSVECTOR GENERATED ALWAYS AS (
    to_tsvector(
      'english',
      COALESCE(trigger_summary, '') || ' ' ||
      COALESCE(lesson_guidance, '') || ' ' ||
      COALESCE(pattern_type, '')
    )
  ) STORED,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  first_activated_at TIMESTAMPTZ,
  superseded_by UUID REFERENCES public.knowledge_lessons(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_active_lesson_independently_validated
    CHECK (
      active = FALSE OR (
        independent_validation IS NOT NULL
        AND jsonb_typeof(independent_validation) = 'object'
        AND (independent_validation ->> 'approved')::BOOLEAN IS TRUE
      )
    )
);

-- 5. Knowledge Lesson Provenance (append-only)
CREATE TABLE IF NOT EXISTS public.knowledge_lesson_sources (
  lesson_id UUID NOT NULL REFERENCES public.knowledge_lessons(id) ON DELETE RESTRICT,
  training_project_id UUID NOT NULL REFERENCES public.training_projects(id) ON DELETE RESTRICT,
  evaluation_id UUID,
  source_role TEXT NOT NULL CHECK (source_role IN ('diagnostic_failure', 'positive_exemplar')),
  diagnostic_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (lesson_id, training_project_id),
  CONSTRAINT chk_diagnostic_requires_eval_id
    CHECK (source_role <> 'diagnostic_failure' OR evaluation_id IS NOT NULL),
  CONSTRAINT fk_lesson_source_eval_project
    FOREIGN KEY (evaluation_id, training_project_id)
    REFERENCES public.training_evaluations(id, training_project_id)
    ON DELETE RESTRICT
);

-- Trigger 1: Freeze generation-defining training_batches fields once projects are attached
CREATE OR REPLACE FUNCTION public.protect_frozen_batch()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.training_projects WHERE batch_id = OLD.id) THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Cannot delete training_batch with attached projects';
    END IF;
    IF NEW.batch_code IS DISTINCT FROM OLD.batch_code
      OR NEW.purpose IS DISTINCT FROM OLD.purpose
      OR NEW.generation_strategy IS DISTINCT FROM OLD.generation_strategy
      OR NEW.target_weaknesses IS DISTINCT FROM OLD.target_weaknesses
      OR NEW.schema_version IS DISTINCT FROM OLD.schema_version
    THEN
      RAISE EXCEPTION 'Generation-defining training_batches fields are frozen once projects are attached';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_frozen_batch
  BEFORE UPDATE OR DELETE ON public.training_batches
  FOR EACH ROW EXECUTE FUNCTION public.protect_frozen_batch();

-- Trigger 2: Batch purpose <-> split compatibility + auto-freeze unseen_eval on validation
CREATE OR REPLACE FUNCTION public.enforce_training_project_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  b_purpose TEXT;
BEGIN
  SELECT purpose INTO b_purpose FROM public.training_batches WHERE id = NEW.batch_id;
  IF b_purpose IS NULL THEN
    RAISE EXCEPTION 'Invalid batch_id %', NEW.batch_id;
  END IF;

  IF b_purpose = 'fresh_holdout' AND NEW.split <> 'unseen_eval' THEN
    RAISE EXCEPTION 'fresh_holdout batches may only contain unseen_eval projects';
  END IF;
  IF b_purpose = 'adaptive_weakness' AND NEW.split <> 'train' THEN
    RAISE EXCEPTION 'adaptive_weakness batches may only contain train projects';
  END IF;

  IF NEW.split = 'unseen_eval' AND NEW.validation_status = 'validated' AND NEW.frozen_at IS NULL THEN
    NEW.frozen_at := NOW();
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_training_project_integrity
  BEFORE INSERT OR UPDATE ON public.training_projects
  FOR EACH ROW EXECUTE FUNCTION public.enforce_training_project_integrity();

-- Trigger 3: Holdout immutability, evaluated/cited immutability, and validation invalidation on train edits
CREATE OR REPLACE FUNCTION public.protect_training_project_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  has_eval BOOLEAN;
  has_lesson_ref BOOLEAN;
  core_changed BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.split IS DISTINCT FROM OLD.split OR NEW.holdout_cohort IS DISTINCT FROM OLD.holdout_cohort THEN
      RAISE EXCEPTION 'split and holdout_cohort are immutable after creation';
    END IF;
  END IF;

  IF OLD.split = 'unseen_eval' AND (OLD.validation_status = 'validated' OR OLD.frozen_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Frozen unseen_eval holdout projects are completely immutable';
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.training_evaluations WHERE training_project_id = OLD.id) INTO has_eval;
  SELECT EXISTS (SELECT 1 FROM public.knowledge_lesson_sources WHERE training_project_id = OLD.id) INTO has_lesson_ref;

  IF TG_OP = 'UPDATE' THEN
    core_changed := (
      NEW.batch_id IS DISTINCT FROM OLD.batch_id
      OR NEW.schema_version IS DISTINCT FROM OLD.schema_version
      OR NEW.archetype IS DISTINCT FROM OLD.archetype
      OR NEW.behaviour_tags IS DISTINCT FROM OLD.behaviour_tags
      OR NEW.client_profile IS DISTINCT FROM OLD.client_profile
      OR NEW.original_request IS DISTINCT FROM OLD.original_request
      OR NEW.intake_context IS DISTINCT FROM OLD.intake_context
      OR NEW.simulated_turns IS DISTINCT FROM OLD.simulated_turns
      OR NEW.expected_output IS DISTINCT FROM OLD.expected_output
    );
  END IF;

  IF has_eval OR has_lesson_ref THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Cannot delete training_project referenced by evaluations or knowledge lessons';
    END IF;
    IF core_changed
      OR NEW.validation_status IS DISTINCT FROM OLD.validation_status
      OR NEW.validator_notes IS DISTINCT FROM OLD.validator_notes
      OR NEW.frozen_at IS DISTINCT FROM OLD.frozen_at
    THEN
      RAISE EXCEPTION 'Cannot modify training_project fields after evaluation or knowledge lesson citation';
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.validation_status = 'validated' AND core_changed THEN
    IF NEW.validation_status = 'validated' THEN
      NEW.validation_status := 'needs_revision';
      NEW.validator_notes := NULL;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_training_project_immutability
  BEFORE UPDATE OR DELETE ON public.training_projects
  FOR EACH ROW EXECUTE FUNCTION public.protect_training_project_immutability();

-- Trigger 4: Evaluations lock training_projects row (FOR UPDATE) + append-only immutability
CREATE OR REPLACE FUNCTION public.enforce_eval_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  p_status TEXT;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'Historical training_evaluations records are append-only and immutable';
  END IF;

  SELECT validation_status INTO p_status
  FROM public.training_projects
  WHERE id = NEW.training_project_id
  FOR UPDATE;

  IF p_status IS DISTINCT FROM 'validated' THEN
    RAISE EXCEPTION 'Evaluations require training_projects.validation_status = validated (got %)', p_status;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_eval_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.training_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_eval_integrity();

-- Trigger 5: Permanent immutability after first activation (even after deactivation)
CREATE OR REPLACE FUNCTION public.enforce_lesson_activation_and_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  has_source BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.first_activated_at IS NOT NULL THEN
      RAISE EXCEPTION 'Once activated, knowledge_lessons cannot be deleted; retire via active=FALSE and supersede';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.first_activated_at IS NOT NULL THEN
    IF NEW.schema_version IS DISTINCT FROM OLD.schema_version
      OR NEW.lesson_version IS DISTINCT FROM OLD.lesson_version
      OR NEW.scope IS DISTINCT FROM OLD.scope
      OR NEW.domain_tags IS DISTINCT FROM OLD.domain_tags
      OR NEW.pattern_type IS DISTINCT FROM OLD.pattern_type
      OR NEW.trigger_summary IS DISTINCT FROM OLD.trigger_summary
      OR NEW.lesson_guidance IS DISTINCT FROM OLD.lesson_guidance
      OR NEW.validated_example IS DISTINCT FROM OLD.validated_example
      OR NEW.source_batch_id IS DISTINCT FROM OLD.source_batch_id
      OR NEW.source_split IS DISTINCT FROM OLD.source_split
      OR NEW.validation_score IS DISTINCT FROM OLD.validation_score
      OR NEW.independent_validation IS DISTINCT FROM OLD.independent_validation
      OR NEW.first_activated_at IS DISTINCT FROM OLD.first_activated_at
    THEN
      RAISE EXCEPTION 'knowledge_lessons are permanently immutable after first activation; create a new lesson_version and revalidate';
    END IF;
  END IF;

  IF NEW.active = TRUE THEN
    SELECT EXISTS (SELECT 1 FROM public.knowledge_lesson_sources WHERE lesson_id = NEW.id) INTO has_source;
    IF NOT has_source THEN
      RAISE EXCEPTION 'Active knowledge_lessons require at least one validated train source in knowledge_lesson_sources';
    END IF;
    IF NEW.first_activated_at IS NULL THEN
      NEW.first_activated_at := NOW();
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_lesson_activation_and_immutability
  BEFORE INSERT OR UPDATE OR DELETE ON public.knowledge_lessons
  FOR EACH ROW EXECUTE FUNCTION public.enforce_lesson_activation_and_immutability();

-- Trigger 6: knowledge_lesson_sources is append-only + concurrency-safe row lock on parent lesson
CREATE OR REPLACE FUNCTION public.enforce_lesson_source_provenance()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  p_split TEXT;
  p_status TEXT;
  p_batch_id UUID;
  l_batch_id UUID;
  eval_exists BOOLEAN;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'knowledge_lesson_sources is append-only; create a new lesson_version to change provenance';
  END IF;

  SELECT source_batch_id INTO l_batch_id
  FROM public.knowledge_lessons
  WHERE id = NEW.lesson_id
  FOR UPDATE;

  SELECT split, validation_status, batch_id INTO p_split, p_status, p_batch_id
  FROM public.training_projects
  WHERE id = NEW.training_project_id;

  IF p_split IS DISTINCT FROM 'train' OR p_status IS DISTINCT FROM 'validated' THEN
    RAISE EXCEPTION 'Knowledge lessons may only cite validated train projects (got split=%, status=%)', p_split, p_status;
  END IF;

  IF l_batch_id IS NOT NULL AND l_batch_id IS DISTINCT FROM p_batch_id THEN
    RAISE EXCEPTION 'knowledge_lessons.source_batch_id (%) must match source project batch_id (%)', l_batch_id, p_batch_id;
  END IF;

  IF NEW.evaluation_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.training_evaluations
      WHERE id = NEW.evaluation_id AND training_project_id = NEW.training_project_id
    ) INTO eval_exists;

    IF NOT eval_exists THEN
      RAISE EXCEPTION 'evaluation_id % does not belong to training_project_id %', NEW.evaluation_id, NEW.training_project_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_enforce_lesson_source_provenance
  BEFORE INSERT OR UPDATE OR DELETE ON public.knowledge_lesson_sources
  FOR EACH ROW EXECUTE FUNCTION public.enforce_lesson_source_provenance();

-- Write-Disable Triggers (Row-level INSERT/UPDATE/DELETE + Statement-level TRUNCATE)
CREATE TRIGGER trg_writes_enabled_batches
  BEFORE INSERT OR UPDATE OR DELETE ON public.training_batches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_training_writes_enabled();
CREATE TRIGGER trg_truncate_disabled_batches
  BEFORE TRUNCATE ON public.training_batches
  FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_training_writes_enabled();

CREATE TRIGGER trg_writes_enabled_projects
  BEFORE INSERT OR UPDATE OR DELETE ON public.training_projects
  FOR EACH ROW EXECUTE FUNCTION public.enforce_training_writes_enabled();
CREATE TRIGGER trg_truncate_disabled_projects
  BEFORE TRUNCATE ON public.training_projects
  FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_training_writes_enabled();

CREATE TRIGGER trg_writes_enabled_evaluations
  BEFORE INSERT OR UPDATE OR DELETE ON public.training_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_training_writes_enabled();
CREATE TRIGGER trg_truncate_disabled_evaluations
  BEFORE TRUNCATE ON public.training_evaluations
  FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_training_writes_enabled();

CREATE TRIGGER trg_writes_enabled_lessons
  BEFORE INSERT OR UPDATE OR DELETE ON public.knowledge_lessons
  FOR EACH ROW EXECUTE FUNCTION public.enforce_training_writes_enabled();
CREATE TRIGGER trg_truncate_disabled_lessons
  BEFORE TRUNCATE ON public.knowledge_lessons
  FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_training_writes_enabled();

CREATE TRIGGER trg_writes_enabled_lesson_sources
  BEFORE INSERT OR UPDATE OR DELETE ON public.knowledge_lesson_sources
  FOR EACH ROW EXECUTE FUNCTION public.enforce_training_writes_enabled();
CREATE TRIGGER trg_truncate_disabled_lesson_sources
  BEFORE TRUNCATE ON public.knowledge_lesson_sources
  FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_training_writes_enabled();

-- Indexes
CREATE INDEX IF NOT EXISTS idx_training_projects_split_cohort_arch
  ON public.training_projects (split, holdout_cohort, archetype, validation_status)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_training_projects_behaviour_gin
  ON public.training_projects USING GIN (behaviour_tags);

CREATE INDEX IF NOT EXISTS idx_training_evals_run_mode_versions
  ON public.training_evaluations (run_id, mode, model_name, prompt_version, knowledge_snapshot_version, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_training_evals_project
  ON public.training_evaluations (training_project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_knowledge_lessons_active_scope
  ON public.knowledge_lessons (active, scope, validation_score DESC)
  WHERE active = TRUE;

CREATE INDEX IF NOT EXISTS idx_knowledge_lessons_domain_gin
  ON public.knowledge_lessons USING GIN (domain_tags);

CREATE INDEX IF NOT EXISTS idx_knowledge_lessons_fts
  ON public.knowledge_lessons USING GIN (fts_vector);

CREATE INDEX IF NOT EXISTS idx_knowledge_lesson_sources_project
  ON public.knowledge_lesson_sources (training_project_id, evaluation_id);

-- Row Level Security & Least-Privilege Grants (explicitly revoke TRUNCATE from service_role)
ALTER TABLE public.training_system_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_lesson_sources ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.training_system_controls,
  public.training_batches,
  public.training_projects,
  public.training_evaluations,
  public.knowledge_lessons,
  public.knowledge_lesson_sources
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
  public.enforce_training_writes_enabled(),
  public.is_valid_dimension_scores(JSONB),
  public.is_valid_turn_evaluations(JSONB),
  public.protect_frozen_batch(),
  public.enforce_training_project_integrity(),
  public.protect_training_project_immutability(),
  public.enforce_eval_integrity(),
  public.enforce_lesson_activation_and_immutability(),
  public.enforce_lesson_source_provenance()
FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE ON public.training_system_controls TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_batches TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_projects TO service_role;
GRANT SELECT, INSERT ON public.training_evaluations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_lessons TO service_role;
GRANT SELECT, INSERT ON public.knowledge_lesson_sources TO service_role;

GRANT EXECUTE ON FUNCTION
  public.enforce_training_writes_enabled(),
  public.is_valid_dimension_scores(JSONB),
  public.is_valid_turn_evaluations(JSONB),
  public.protect_frozen_batch(),
  public.enforce_training_project_integrity(),
  public.protect_training_project_immutability(),
  public.enforce_eval_integrity(),
  public.enforce_lesson_activation_and_immutability(),
  public.enforce_lesson_source_provenance()
TO service_role;