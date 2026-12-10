# Round 2 Submission Report

This is the final structured report for Round 2 (The Build). It consolidates the judge-facing
documentation: [README](README.md), [Architecture](ARCHITECTURE.md), [Data Model](DATA_MODEL.md),
[API Reference](API_REFERENCE.md), [User Guide](USER_GUIDE.md), [Setup and Deployment](SETUP_AND_DEPLOYMENT.md),
[Testing](TESTING.md), [Technical Decisions](TECHNICAL_DECISIONS.md), and
[Round 1 Compliance](ROUND_1_COMPLIANCE.md).

Judging criteria and their weighting are taken from the original submission documents.

## A. Executive Summary

BriefReady is delivered as a two-sided AI clarification platform: a freelancer workspace where a pasted
client request is analysed into confirmed requirements, unclear items, missing decisions, prioritised
clarification questions and an editable brief; a private, shareable client interview link (no client
login) where the client answers plain-language questions one at a time; and a structured final report
that separates confirmed requirements from unresolved details and potential contradictions, with
editable deliverables and project outcomes tracked on a dashboard. The delivered implementation uses a
React frontend, an Express backend with Zod validation and centralized error handling, PostgreSQL via
Supabase, and Google Gemini (preferred) or NVIDIA NIM as the AI provider, with a shared 90-lesson
knowledge library.

## B. Problem and Target Users

The original problem: freelancers and small teams receive short project requests that omit pages,
features, content, deadlines and definition of done; guessing these details causes mismatched
expectations, scope creep, delays and disputes.

Target users: freelancers and small service providers (primary workspace users) and clients who
commission them (secondary users, interact only through a browser-based interview link, no account).

## C. Proposed Solution and How It Is Delivered

Three-stage clarification model implemented as:

1. **Freelancer Preparation** — paste the original request, optional intake context, client label;
   `POST /api/analyze` runs the developer analysis and validates strict evidence grounding; the
   workspace opens on the Final Requirements Report.
2. **Adaptive Client Interview** — create a client interview link (`POST /api/briefs/:id/interview`);
   the client opens `/interview/<token>` without login and answers one question at a time with
   plain-language explanations; answers are idempotent and version-checked.
3. **Structured Freelancer Report** — the interview report separates confirmed requirements from
   unresolved items and AI recommendations; the freelancer reviews it, resolves clarification
   questions, approves or dismisses pending suggestions, edits the editable brief, marks the brief
   reviewed, and records the project outcome.

## D. End-to-End Workflow

1. Freelancer opens **New Request**, pastes the original request and optional intake context, clicks
   **Analyze Request**.
2. The backend stores the brief and the workspace opens on the **Final Requirements Report** tab.
3. Freelancer creates/copies a client interview link (reuse with `regenerate: false`; regenerate
   replaces the open session).
4. The client opens the link and answers questions one at a time.
5. The interview finishes (`completed` or `needs_freelancer_review`).
6. The freelancer reviews the report, resolves clarifications, approves/dismisses suggestions, edits
   the **Editable Brief & Checklist**, marks the brief reviewed, and sets the project outcome
   (Converted / Rejected with a rejection reason for rejections).
7. The data is visible on the **Dashboard** and in the workspace **History**.

## E. Features Delivered

Delivered and verified by automated tests (backend 178 tests / 36 files, frontend 31 tests / 6
files; all passing):

- Intake with verbatim original request storage and optional intake context.
- Analysis with strict evidence grounding, Confirmed/Unclear/Missing labeling, ambiguity explanations,
  prioritised clarification questions (high/medium/low) targeting unclear findings, missing findings
  or intake-context fields.
- Clarification submission (`POST /api/briefs/:id/clarifications`) producing clarified facts,
  follow-up questions, and new editable-brief deliverables sourced from clarified facts.
- A mounted **Clarifications** tab with empty/loading/error/success states, accessible answer fields,
  persisted answers and clarified facts, and a live count of open questions.
- Configurable vague-term rules for "modern", "simple" and "ASAP" with the verbatim source sentence,
  a reason and a follow-up question; domain phrases and already-raised terms are skipped.
- Client interview links (private, token-based), reuse/regenerate semantics, public client interview
  with plain-language explanations, idempotent answer submission, version conflict handling.
- Interview turn evaluation: answer assessment (clear/vague/contradictory/incomplete), extracted
  facts with evidence provenance, gap evaluations with status monotonicity, contradiction handling,
  completion rules (unresolved items route to `needs_freelancer_review`).
- Final report (confirmed requirements, open questions, AI recommendations, additional insights,
  pending suggestions with approve/dismiss).
- Editable brief and deliverables checklist with provenance validation, manual edits and version
  conflicts.
- Outcomes (converted/rejected with rejection reasons), dashboard metrics (overview, funnel,
  rejection breakdown, pipeline), workspace history.
- Dialog focus management (initial focus, Tab wrap, Escape, focus restore, scroll lock) with one shared
  stack: only the topmost nested dialog traps keys and restores focus.
- Two AI providers with parity (Gemini when configured, NVIDIA NIM fallback).

Residual limitations: vague-term detection is heuristic (it flags wording but cannot infer intent);
clarification answers are append-only; there is no automated visual-regression suite; the two-account
RLS isolation check has not been run against the live project (migrations 001–008 are applied).

Full requirement-by-requirement status: [Round 1 Compliance](ROUND_1_COMPLIANCE.md).

## F. Architecture and Technical Decisions

- Frontend: React 19 + Vite 6 + Tailwind CSS 4; routing by pathname (`/interview/:token` renders the
  public client page).
- Backend: Node.js + Express 4; dependency injection in `createApp`; Zod request validation; centralized
  error handling; rate limiters (general 60/min; analyze 10/min; public answer 20/min; public read 60/min);
  JSON body limit 32kb.
- Database: PostgreSQL via Supabase; `public.briefs` and `public.interview_sessions` with RLS; service
  role access from the backend only; optimistic concurrency via version columns.
- Auth: individual freelancer accounts via custom auth (argon2id + JWT) (`/api/auth/signup|login|logout|refresh`),
  server-side verification of `Authorization: Bearer` tokens, and `briefs.owner_user_id` ownership with
  RLS policies for the `authenticated` role; interview token (256-bit, stored hashed) for clients.
- AI: Google Gemini Interactions API (stateful interactions, handover, shared 90-lesson knowledge
  library) when `GEMINI_API_KEY` is set; NVIDIA NIM (chat completions, JSON mode) as fallback.
- Key decisions: strict no-fabrication validation, deterministic gap registry with monotonic status
  transitions, deliverable provenance validation, suggestion key validation, AI envelope v2 with
  prototype-pollution protection, knowledge library minimum of 90 (fail closed).

Details: [Architecture](ARCHITECTURE.md), [Technical Decisions](TECHNICAL_DECISIONS.md).

## G. APIs, AI Models, Datasets, Libraries, External Services

APIs:

- Backend REST API (see [API Reference](API_REFERENCE.md)): analyze, dashboard, briefs CRUD, brief
  patch, clarifications, interview create/monitor/reject, public interview view and answer.
- Client interview public endpoints are unauthenticated (token in path) and idempotent.

AI models and providers:

- Google Gemini: model `gemini-3.5-flash-lite` by default (`GEMINI_MODEL`).
- NVIDIA NIM: model `nvidia/nemotron-3.5-bolt-e4b` by default; base URL default
  `https://integrate.api.nvidia.com/v1`; used for analysis, clarification processing, interview start
  question and turn evaluation.

Datasets and libraries:

- Knowledge library: 90 active lessons (v2 consolidation: 28 general, 62 domain; the v1 file had 101
  lessons: 30 general, 71 domain). Loaded as transferable reasoning guidance only.
- Training corpus: synthetic projects (`training_projects`), evaluations (`training_evaluations`), and
  knowledge lessons with provenance (`knowledge_lesson_sources`).

Libraries used: React 19, Vite 6, Tailwind CSS 4, Express 4, Zod 3, `@supabase/supabase-js`,
`@google/genai`, `express-rate-limit`, `cors`, `dotenv`.

External services: Supabase (PostgreSQL), Google Gemini API, NVIDIA NIM API.

## H. Testing and Evidence

- Backend: 36 test files, 178 tests, 0 failures (`cd backend && npm test`).
- Frontend: 6 test files, 31 tests, 0 failures (`cd frontend && npm test`).
- Frontend production build: 47 modules transformed; `dist/index.html`, CSS 42.21 kB (7.56 kB gzip),
  JS 346.32 kB (98.87 kB gzip).
- Test approach: in-memory repository and AI function injection; no live Supabase or live AI calls in
  tests.
- Evaluation evidence (from the earlier Phase 3 evaluation artifacts, not part of the delivered test
  suite): scenario checkpoints `scn_straightforward` and `scn_compliance_healthcare`; Test A baseline
  runs injected `lessonsInjectedCount: 0`, Test B full-library runs injected `lessonsInjectedCount: 90`.

Not verified here: the two-account RLS isolation check (tests use injected auth service), live
NVIDIA NIM calls, automated browser end-to-end tests. The primary screens were inspected
manually in Chrome at desktop, tablet and mobile widths against a seeded local backend. (Migrations
001–008 were applied to the hosted project; live custom auth and a real Gemini call were verified
separately.)

## I. Known Limitations and Future Improvements

- Vague-term detection is rule-based: it flags "modern", "simple" and "ASAP" with evidence and a
  follow-up question, but it cannot infer what the client meant. The client still has to clarify.
- Clarification answers are append-only; a submitted answer cannot be edited, so a correction needs a
  new follow-up question.
- Session tokens are stored in localStorage (`briefready_session`); moving to httpOnly cookies requires backend changes.
- Primary screens were visually verified at three viewports, but there is no automated visual-regression
  suite and unusual viewport sizes were not audited.
- Database RLS policies are defined in migration `007` and must be verified against the deployed Supabase
  project (the automated suite uses an in-memory repository).
- The original proposal stated "no integrations are required"; the delivered application requires
  Supabase for persistence and a configured AI
  provider for AI features. Without those keys the API returns `503 AUTH_NOT_CONFIGURED` /
  `503 AI_NOT_CONFIGURED`; tests use injected fakes.

## J. Documentation Index

- [README](README.md) — project overview and required content.
- [Architecture](ARCHITECTURE.md) — system and module architecture.
- [Data Model](DATA_MODEL.md) — schema, JSON structures, lifecycle.
- [API Reference](API_REFERENCE.md) — endpoints, auth, errors, idempotency.
- [User Guide](USER_GUIDE.md) — end-user workflow.
- [Setup and Deployment](SETUP_AND_DEPLOYMENT.md) — local setup, env var names, deployment.
- [Testing](TESTING.md) — test inventory, commands, verified numbers.
- [Technical Decisions](TECHNICAL_DECISIONS.md) — decisions and audit remediation.
- [Round 1 Compliance](ROUND_1_COMPLIANCE.md) — requirement-by-requirement status.

## K. Team Contributions

BriefReady was built solo. Team Orbit: Parshv Chandaria (team leader and sole member). Contact:
chandariaparshv@gmail.com.
