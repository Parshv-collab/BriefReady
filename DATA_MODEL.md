# Data Model

This document describes the database schema of the delivered BriefReady application. It is derived from the
SQL migrations in `backend/supabase/migrations/` (001–009) and from the repository code in
`backend/src/db/supabase.js`. It does not connect to any database and does not modify anything.

**Verification note:** table/column definitions below are taken from the migration files. JSONB column
shapes are additionally described from the Zod schemas in `backend/src/schemas/` and the validators; where
a shape could not be confirmed against a migration or schema, it is marked **inferred**.

## 1. Entity Relationship Overview

```mermaid
erDiagram
    users ||--o{ briefs : "owns"
    briefs ||--o{ interview_sessions : "has"
    interview_sessions }o--|| briefs : "belongs to"

    users {
        uuid id PK
        text email UK
        text password_hash
        timestamptz created_at
        timestamptz updated_at
    }
    briefs {
        uuid id PK
        uuid owner_user_id FK
        text owner_token_hash
        text client_label
        text original_request
        jsonb intake_context
        jsonb findings
        jsonb clarification_questions
        jsonb clarification_answers
        jsonb clarified_facts
        jsonb follow_up_questions
        jsonb editable_brief
        text outcome_notes
        timestamptz outcome_verified_at
        integer version
        text outcome_status
        text rejection_reason
        text rejection_note
        timestamptz brief_reviewed_at
        text developer_interaction_id
        jsonb developer_history
        timestamptz created_at
        timestamptz updated_at
    }
    interview_sessions {
        uuid id PK
        uuid brief_id FK
        text interview_token_hash UK
        text status
        jsonb current_question
        jsonb turns
        jsonb report
        jsonb last_submission
        integer version
        integer max_turns
        timestamptz expires_at
        timestamptz started_at
        timestamptz completed_at
        timestamptz first_opened_at
        text client_interaction_id
        jsonb handover_context
        jsonb conversation_messages
        timestamptz interaction_created_at
        integer interaction_recovered_count
        timestamptz created_at
        timestamptz updated_at
    }
```

Relationships implemented by the schema and code:

- One brief has zero or more interview sessions (one-to-many; sessions reference `briefs(id)` with
  `ON DELETE CASCADE`).
- Freelancer ownership is a foreign key: `briefs.owner_user_id → users(id)` (`ON DELETE CASCADE`). Accounts live in the `public.users` table (custom auth: argon2id password hashing).
- Each interview session is reachable only through its interview token (stored hashed).
- Ownership is enforced twice: application queries filter by the verified `owner_user_id`, and RLS
  policies (`briefs_owner_select/insert/update/delete`, `interview_sessions_owner_*`) restrict the
  `authenticated` role to rows where `owner_user_id = auth.uid()` (sessions via their brief).
- `owner_token_hash` is legacy: legacy anonymous rows keep their hash but no longer authenticate
  anyone, and no new token is ever issued.

## 2. Tables

### 2.1 `public.briefs`

Created by `001_create_briefs.sql`, extended by `002_add_version_column.sql`,
`004_add_project_outcomes.sql`, `006_add_gemini_interactions.sql` and
`007_add_auth_ownership_and_rls.sql`.

| Column | Type | Constraints / defaults | Notes |
| --- | --- | --- | --- |
| `id` | UUID | PRIMARY KEY | Backend-generated UUID. |
| `owner_user_id` | UUID | nullable for legacy rows, FK `public.users(id)` ON DELETE CASCADE (fixed by `009`) | Owner of the brief. Set from the verified access token only; never from request input. |
| `owner_token_hash` | TEXT | nullable (legacy) | Pre-account workspace token hash. Retained for auditability; no longer authenticates anyone. |
| `client_label` | TEXT | nullable | Optional client label chosen by the freelancer. |
| `original_request` | TEXT | NOT NULL | The verbatim original request message (immutable after creation). |
| `intake_context` | JSONB | NOT NULL | Contextual intake fields (projectType, budget, deadline, targetAudience, mainObjective, existingMaterials, additionalNotes). |
| `findings` | JSONB | NOT NULL | AI analysis output: confirmed / unclear / missing. |
| `clarification_questions` | JSONB | NOT NULL, default `[]` | Prioritised clarification questions (high/medium/low with a target). |
| `clarification_answers` | JSONB | NOT NULL, default `[]` | Freelancer-submitted answers to clarification questions. |
| `clarified_facts` | JSONB | NOT NULL, default `[]` | Facts derived from clarification answers. |
| `follow_up_questions` | JSONB | NOT NULL, default `[]` | Adaptive follow-up questions generated from clarification answers. |
| `editable_brief` | JSONB | NOT NULL | Editable brief: title, summary, deliverables, pendingSuggestions, manualEdits flags. |
| `outcome_notes` | TEXT | nullable | Free-text notes on the project outcome. |
| `outcome_verified_at` | TIMESTAMPTZ | nullable | Timestamp when the outcome was verified. |
| `version` | INTEGER | NOT NULL, default 1 | Optimistic concurrency version. |
| `outcome_status` | TEXT | nullable, CHECK IN (`converted`, `rejected`) | Project outcome. |
| `rejection_reason` | TEXT | nullable, CHECK IN (`budget_disagreement`, `timeline_disagreement`, `chose_another_provider`, `requirements_unsuitable`, `stopped_responding`, `other`) | Required when `outcome_status = 'rejected'`. |
| `rejection_note` | TEXT | nullable | Client-stated or freelancer-entered explanation of the rejection. |
| `brief_reviewed_at` | TIMESTAMPTZ | nullable | Set when the freelancer marks the brief reviewed. |
| `developer_interaction_id` | TEXT | nullable | Gemini interaction id for the developer analysis (Phase 1 Gemini integration). |
| `developer_history` | JSONB | NOT NULL, default `[]` | Persisted developer conversation context. |
| `created_at` | TIMESTAMPTZ | NOT NULL, default NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL, default NOW() | |

Indexes: `idx_briefs_owner_created` on `(owner_token_hash, created_at DESC)` (legacy) and
`idx_briefs_owner_user_created` on `(owner_user_id, created_at DESC)`.

RLS is enabled. The backend uses the service role key (bypasses RLS) and filters by `owner_user_id`;
the `authenticated` role is limited to its own rows by policy, and `anon` has no access at all.
A trigger (`trg_briefs_owner_immutable`) makes `owner_user_id` immutable, so ownership cannot be
transferred by an update.

### 2.2 `public.interview_sessions`

Created by `003_add_interview_sessions.sql`, extended by `004_add_project_outcomes.sql` and
`006_add_gemini_interactions.sql`.

| Column | Type | Constraints / defaults | Notes |
| --- | --- | --- | --- |
| `id` | UUID | PRIMARY KEY | Backend-generated UUID. |
| `brief_id` | UUID | NOT NULL, REFERENCES `briefs(id)` ON DELETE CASCADE | |
| `interview_token_hash` | TEXT | NOT NULL, UNIQUE | SHA-256 hash of the interview token; the raw token is never stored. |
| `status` | TEXT | NOT NULL, default `pending`, CHECK IN (`pending`, `in_progress`, `completed`, `needs_freelancer_review`, `closed`) | |
| `current_question` | JSONB | nullable | The current interview question (with plainExplanation etc.). |
| `turns` | JSONB | NOT NULL, default `[]` | Ordered client turns (question/answer pairs). |
| `report` | JSONB | nullable | Structured report produced at completion (confirmedFromInterview, aiRecommendations, unresolved items, suggested deliverables, etc.). |
| `last_submission` | JSONB | nullable | Idempotency replay record for the last client answer. |
| `version` | INTEGER | NOT NULL, default 1 | Optimistic concurrency version. |
| `max_turns` | INTEGER | NOT NULL, default 12 (the interview create route sets `maxTurns: 25`) | Maximum number of turns. |
| `expires_at` | TIMESTAMPTZ | NOT NULL | Link expiry. |
| `started_at` | TIMESTAMPTZ | nullable | First answer timestamp. |
| `completed_at` | TIMESTAMPTZ | nullable | Completion timestamp (completed or needs_freelancer_review). |
| `first_opened_at` | TIMESTAMPTZ | nullable | Set when the client first opened the link. |
| `client_interaction_id` | TEXT | nullable | Gemini interaction id for the client interview conversation. |
| `handover_context` | JSONB | nullable | Developer-to-client handover context (minus heavy library content). |
| `conversation_messages` | JSONB | NOT NULL, default `[]` | Persisted conversation messages for Gemini chaining. |
| `interaction_created_at` | TIMESTAMPTZ | nullable | When the client interaction was created. |
| `interaction_recovered_count` | INTEGER | NOT NULL, default 0 | Number of interaction recoveries. |
| `created_at` | TIMESTAMPTZ | NOT NULL, default NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL, default NOW() | |

Indexes: `idx_interview_sessions_brief_created` on `(brief_id, created_at DESC)`; `idx_interview_sessions_token_hash` on `(interview_token_hash)`.
RLS is enabled on this table; access is via the service role key only.

Training tables (`005_add_training_knowledge.sql`) — backend-only, service-role access, write-disable
triggers and RLS:

| Table | Purpose |
| --- | --- |
| `training_system_controls` | Control flags (`training_writes_enabled`, `knowledge_retrieval_enabled`). |
| `training_batches` | Synthetic training batch metadata (id, batch_code unique, purpose, generation_strategy, target_weaknesses, schema_version, created_at). |
| `training_projects` | Synthetic train/unseen_eval projects with original request, intake context, simulated turns, expected output, validation status, frozen state. |
| `training_evaluations` | Append-only evaluation runs with trainee output, dimension scores, turn evaluations, BA quality score, critical failures, passed flag. |
| `knowledge_lessons` | Immutable knowledge lessons (scope, domain tags, pattern type, trigger summary, guidance, validation score, independent validation, full-text search vector). Append-only after first activation (`first_activated_at`). |
| `knowledge_lesson_sources` | Provenance for knowledge lessons (lesson_id, training_project_id, evaluation_id, source_role, diagnostic notes). |

Constraints in the training schema include: unseen_eval projects are frozen when validated; evaluations
require their training project to be validated and are append-only; active knowledge lessons require at
least one validated train source and independent validation approval; dimension scores and turn
evaluations are validated by SQL functions.

## 3. JSON Structures (inferred from Zod schemas and validators)

The following shapes are enforced by the Zod schemas in `backend/src/schemas/briefSchemas.js` and
`backend/src/schemas/interviewSchemas.js` and by the validators. Where the AI is not required to emit an
id (the initial analysis schemas do not include ids), the backend assigns ids when persisting.

### `findings` (stored in `briefs.findings`)

```json
{
  "confirmed": [ { "statement": "...", "sourceQuote": "..." | null, "sourceClauseIndex": 0 | null } ],
  "unclear": [ { "statement": "...", "ambiguity": "...", "sourceQuote": "..." | null, "sourceClauseIndex": 0 | null } ],
  "missing": [ { "topic": "...", "reason": "..." } ]
}
```

- Every `confirmed`/`unclear` item must cite evidence: either `sourceClauseIndex` (0-based index into
  `requestClauses`) or an exact `sourceQuote` substring of the original request.
- `unclear` items must include `ambiguity`.

### `clarification_questions`

```json
[ { "priority": "high|medium|low", "question": "...", "rationale": "...",
     "target": { "kind": "unclear"|"missing", "index": 0 } | { "kind": "context", "field": "projectType|budget|deadline|targetAudience|mainObjective|existingMaterials|additionalNotes" } } ]
```

### `clarification_answers`

```json
[ { "id": "...", "questionId": "...", "answer": "...", "answeredAt": "ISO-8601" } ]
```

### `clarified_facts`

```json
[ { "id": "...", "answerId": "...", "statement": "...", "status": "confirmed|unclear",
     "ambiguity": "..." | null } ]
```

### `follow_up_questions`

```json
[ { "priority": "high|medium|low", "question": "...", "rationale": "...", "basedOnAnswerIndex": 0 } ]
```

### `editable_brief`

```json
{ "title": "...", "summary": "...", "deliverables": [ { "id": "...", "title": "...", "requirementStatus": "confirmed", "completionStatus": "not_started|in_progress|completed", "sourceType": "original_request|client_clarification|ai_recommendation", "sourceId": "...", "notes": "..." } ], "pendingSuggestions": null | { "title": "...", "summary": "...", "deliverables": [ ... ] }, "manualEdits": { "title": bool, "summary": bool } }
```

- Deliverable `sourceId` must reference a real source: a confirmed finding, a clarified fact, or a
  persisted AI recommendation (validated by `validateDeliverableSources`).
- Approving an AI recommendation sources it as `ai_recommendation` (not as a client fact).

### `interview_sessions` JSON fields

- `current_question`: `{ id, turnNumber, question, plainExplanation, priority, targetSummary }`.
- `turns`: ordered question/answer records with turn numbers.
- `report` (produced at completion): `{ schemaVersion, confirmedFromInterview: [ {id, statement, sourceQuote/clause provenance} ], aiRecommendations: [ {id, category, recommendation, rationale, impact, status, basedOn} ], pendingBriefSuggestions: { title, summary, deliverables }, rejectedSuggestionKeys, unresolvedItems, stillUnresolved, suggestedTitle, suggestedSummary, suggestedDeliverables }`.
- `last_submission`: idempotency record `{ idempotencyKey, response }`.

### Training JSON fields

- `training_projects.expected_output`, `training_projects.simulated_turns`, `training_evaluations.trainee_output`,
  dimension scores (`evidence_grounding`, `ambiguity_handling`, `requirement_completeness`,
  `ba_recommendation_quality`, `deduplication_consistency`, `interview_question_quality`) and turn
  evaluation scores (`necessity_score`, `gap_priority_score`, `client_adaptation_score`,
  `non_repetition_score`, `information_gain_score`) are validated by SQL check functions or by the
  training code.

## 4. Data Lifecycle

- **Brief lifecycle:** created by `POST /api/analyze` (status: no outcome yet; outcome fields null).
  Edited through `PATCH /api/briefs/:id` (title, summary, deliverables, outcome fields) with optimistic
  concurrency. Outcomes (`converted`/`rejected`) are recorded on the brief; rejected projects require a
  rejection reason.
- **Interview session lifecycle:** created by `POST /api/briefs/:id/interview` (status `pending`, first
  question set, token generated). Status transitions: `pending` -> `in_progress` once a turn exists;
  `completed` when the AI completes with no unresolved items; `needs_freelancer_review` when the
  interview ends with unresolved items; `closed` when regenerated or revoked. Sessions expire by
  `expires_at`; expired or closed links are rejected for the client.
- **Clarification lifecycle:** answers are submitted to `POST /api/briefs/:id/clarifications`; each answer
  is validated against existing/unanswered question ids; the response updates `clarification_answers`,
  `clarified_facts`, `follow_up_questions` and the editable brief (merge is validated; nothing is
  fabricated).
- **Training lifecycle:** projects are created per batch/split; unseen_eval projects are frozen after
  validation; evaluations are append-only; knowledge lessons are append-only after first activation
  (deactivation via `active = false`; supersession via `superseded_by`).

## 5. What the Original Proposal Expected vs. What Exists

The original proposal's entity model (freelancer account, client record, project request, original
message, interview session, question/answer, requirement/report, proposal outcome, client history) is
only partially represented:

- `briefs` covers project request + original message + findings + clarification layer + editable brief
  + outcome fields.
- `interview_sessions` covers the interview session, turns and report.
- There is **no** separate freelancer account table, client record table, or dedicated proposal outcome
  table; client history is represented by the workspace-scoped brief list and the frontend interview URL
  cache.

Fields that could not be verified (no migration or code evidence) are listed in the
[ROUND_1_COMPLIANCE](ROUND_1_COMPLIANCE.md) matrix rather than invented here.
