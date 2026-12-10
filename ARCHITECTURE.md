# Architecture

This document describes the architecture of the delivered BriefReady application. It is derived from the
actual source code. Where the original Round 1 proposal and the delivered code differ, the code is the
authority; differences are called out.

## 1. System Overview

BriefReady is a two-part web application:

- A **freelancer workspace** (React SPA) that lets a freelancer create briefs from raw client requests,
  generate client interview links, review the interview results, edit the project brief, and record
  project outcomes.
- A **public client interview** (React SPA rendered at `/interview/:token`) that a client opens in a
  browser without logging in. The client answers plain-language questions one at a time.

Both parts are served by separate hosts in production (frontend static build + backend API server), but
the client interview link is returned by the backend as a relative path (`/interview/<token>`) and is
resolved against the current origin.

```mermaid
flowchart LR
    subgraph Browser
        FE[Frontend React SPA]
        CI[Client Interview Page /interview/:token]
    end
    subgraph BackendServer [Node.js / Express backend]
        API[Routes /api]
        MW[Middleware: CORS, JSON limit, rate limits, workspace/interview token checks]
    end
    DB[(Supabase PostgreSQL)]
    AI[AI providers: Google Gemini / NVIDIA NIM]
    subgraph SupabaseTables [Supabase tables]
        BR[briefs]
        IS[interview_sessions]
        TR[training_* and knowledge_lessons]
    end

    FE -->|fetch with X-Workspace-Token| API
    CI -->|fetch without token| API
    API --> DB
    API --> AI
    API -->|service role| DB
```

## 2. Frontend Architecture

Stack: React 19, Vite 6, Tailwind CSS 4 (via `@tailwindcss/vite`). No router library is used; routing is
handled by inspecting `window.location.pathname` in `frontend/src/App.jsx`:

- If the path matches `/interview/:token`, the app renders `ClientInterviewPage` (public interview).
- Otherwise it renders the `FreelancerWorkspace` (dashboard / intake / brief workspace) inside `AppShell`.

### Main frontend modules

| Module | Responsibility |
| --- | --- |
| `frontend/src/App.jsx` | Top-level routing and workspace state orchestration (active view, active brief, interview session, history). |
| `frontend/src/api/briefsApi.js` | API client: `fetch` wrapper, workspace token acquisition/storage (`briefready_workspace_token` in localStorage), interview link cache (`briefready_interview_links`), and typed API functions (`checkHealth`, `analyzeRequest`, `listBriefs`, `getBrief`, `patchBrief`, `submitClarifications`, `createInterviewSession`, `getInterviewSession`, `rejectInterviewSuggestion`, `getPublicInterview`, `submitPublicInterviewAnswer`). Public interview endpoints are called without the workspace token. |
| `frontend/src/components/AppShell.jsx` | App shell with navigation (Dashboard, New Request, Active Brief, History) and a mobile menu; health status indicator; dialog-focus handling for the mobile menu. |
| `frontend/src/components/DashboardView.jsx` | Workspace overview: stat cards, funnel, pipeline mix, project pipeline list, recorded loss reasons, and the project outcome dialog (mark converted/rejected). |
| `frontend/src/components/IntakeWorkspace.jsx` | New request form: original request textarea (10–8000 characters), optional intake context fields, client label, analyze action. |
| `frontend/src/components/FinalRequirementsReport.jsx` | Final requirements report: project overview, deliverables, requirements (confirmed/unclear/missing with evidence), AI recommendations, open questions, additional insights; pending interview suggestions (suggested title/summary/deliverables/recommendations) with approve (overwrite confirmation) and dismiss (confirmation) actions; "mark reviewed" action. |
| `frontend/src/components/InterviewPanel.jsx` | Client interview controls: copy link, reuse active session, regenerate (destructive, two-click confirmation), pending suggestion rejection, link state handling (only open, unexpired sessions expose the link). |
| `frontend/src/components/EditableBriefPanel.jsx` | Editable brief: title, summary, deliverables checklist (completion status, provenance), pending interview suggestions to add, save with version conflict handling. |
| `frontend/src/components/EvidenceAndFindings.jsx` | Source evidence: original request preserved verbatim, contextual intake (not verified scope), and findings classified as Confirmed / Unclear / Missing with evidence quotes. |
| `frontend/src/components/HistoryDrawer.jsx` | Workspace history drawer listing saved briefs (uses the shared dialog-focus hook). |
| `frontend/src/components/ClientInterviewPage.jsx` | Public client interview: loads the interview view, shows the current question with a plain-language explanation, conversation history, progress indicator, answer submission (idempotency key per attempt), version conflict handling, and completion screen. |
| `frontend/src/components/ClarificationsPanel.jsx` | Clarification question list with answer submission. **Note:** this component exists in source but is not currently rendered by any workspace view; the backend supports the clarification submission endpoint. |
| `frontend/src/utils/focusTrap.js`, `frontend/src/hooks/useDialogFocus.js` | Shared dialog focus management: initial focus, Tab wrapping within the dialog, Escape to close, focus restoration, and scroll locking. Used by `ConfirmDialog`, `HistoryDrawer`, `DashboardView` outcome dialog, and `AppShell` mobile menu. |
| `frontend/src/utils/uiHelpers.js` | Small UI helpers (button labels, interview step formatting, interview URL resolution, error message mapping). |

Styling is Tailwind utility classes defined in `frontend/src/index.css`.

## 3. Backend Architecture

Stack: Node.js, Express 4, Zod 3, `@supabase/supabase-js`, `@google/genai`, `express-rate-limit`, `cors`, `dotenv`.

### App factory and middleware (`backend/src/app.js`)

`createApp({ repository, knowledgeRepository, geminiClientProvider, useGeminiInteractions, analyzeWithAI, processClarificationsWithAI, startInterviewWithAI, evaluateInterviewTurnWithAI })` builds the Express app with dependency injection so tests can supply in-memory repositories and AI functions.

Middleware, in order:

1. CORS restricted to `process.env.CLIENT_ORIGIN` (default `http://localhost:5173`).
2. `express.json({ limit: '32kb' })`.
3. General rate limit on `/api` (60 requests per minute).
4. Routers: `/api/interview` (public interview token routes + workspace-authenticated brief interview routes) and `/api/briefs` (analysis, briefs, dashboard, interview management).
5. JSON payload error handler: `entity.too.large` -> 413 `PAYLOAD_TOO_LARGE`; malformed JSON -> 400 `MALFORMED_JSON`.
6. Centralized error handler: structured `{ error, message }` responses; server errors (>= 500) are logged and, in production, return a generic message.

### Routes

Briefs router (`backend/src/routes/briefs.js`), all requiring a valid workspace token except `GET /api/health`:

- `POST /api/analyze` — body `{ originalRequest, intakeContext?, clientLabel? }`; validates with Zod; runs the developer analysis (Gemini when enabled, otherwise the injected `analyzeWithAI`); validates and assembles the result; persists the brief; returns 201 with the saved brief.
- `GET /api/dashboard` — returns computed workspace metrics (see `backend/src/utils/dashboardMetrics.js`).
- `GET /api/briefs` — workspace-scoped list (limited fields).
- `GET /api/briefs/:id` — one brief (UUID validation).
- `PATCH /api/briefs/:id` — strictly editable fields: `title`, `summary`, `clearPendingSuggestions`, `deliverables` (with provenance validation), `clientLabel`, `outcomeNotes`, `outcomeVerifiedAt`, `outcomeStatus` (`converted`/`rejected`/null), `rejectionReason`, `rejectionNote`, `briefReviewedAt`, `expectedVersion` (optimistic concurrency). Enforces that `rejected` requires a rejection reason.
- `POST /api/briefs/:id/clarifications` — submit answers to the brief's clarification questions (answers must reference existing, unanswered question ids; 1–12 answers).
- `POST /api/briefs/:id/interview`, `GET /api/briefs/:id/interview`, `PATCH /api/briefs/:id/interview` — create (or reuse/regenerate) an interview session, read the latest session, and reject a pending suggestion (only keys matching actual pending suggestions are accepted).

Interview router (`backend/src/routes/interview.js`):

- `POST /api/briefs/:id/interview` (workspace token) — body `{ regenerate?, expiresInDays? }`. If `regenerate: false` and an open session exists, reuses it and returns `{ session }` only. Otherwise creates a new session with a first question, a random interview token, and returns 201 `{ interviewUrl: "/interview/<token>", session }`. Prior open sessions are revoked.
- `GET /api/interview/:token` (public, rate limit 60/min) — returns the public interview view: status, project title, current question, conversation history, turn number, turns completed, max turns, version, expiry, completion timestamp and (once finished) a client summary of confirmed points. Session must be open (not revoked/expired); finished sessions are still readable this way.
- `POST /api/interview/:token/answer` (public, rate limit 20/min) — body `{ expectedVersion, answer, idempotencyKey? }`; idempotent via `Idempotency-Key` header or body. Validates the answer, evaluates the turn, advances the interview state, and returns the updated public view.
- Session availability rules: unknown token -> 404 `INTERVIEW_NOT_FOUND`; revoked -> 410 `INTERVIEW_REVOKED`; expired -> 410 `INTERVIEW_EXPIRED`; answering a finished session -> 409 `INTERVIEW_ALREADY_FINISHED`; version mismatch on answer -> 409 `INTERVIEW_VERSION_CONFLICT`.

### Validation approach

All request bodies are validated with Zod schemas (`backend/src/schemas/briefSchemas.js`,
`backend/src/schemas/interviewSchemas.js`, `backend/src/schemas/aiEnvelope.js`). AI JSON is additionally
validated by strict schemas and validators before being persisted; AI output is never trusted.

- `analysisValidator` / `clarificationValidator`: assemble and merge AI results; enforce verbatim
  evidence (each confirmed/unclear item must cite a `sourceClauseIndex` or an exact `sourceQuote`
  substring), duplicate detection, deliverable provenance validation, clarification answer validation
  (question ids must exist and not already be answered), and merge rules that never invent facts.
- `interviewValidator`: build the gap registry (deterministic gap ids for missing/unclear/context
  targets), segment client answers, validate first questions and turn evaluation output (extracted
  facts with evidence provenance, answer assessment, gap evaluations, next question, report summary),
  reconcile developer gaps against confirmed/declined/deferred/unresolved statuses, and derive session
  status transitions.
- `aiEnvelope` unwraps versioned AI envelopes (`{ schemaVersion, type, payload }`) or legacy flat
  payloads, blocks prototype-pollution keys, and bounds extension keys.

### Database access layer (`backend/src/db/supabase.js`)

A Supabase admin client is created with the service role key; session is not persisted. Repository
methods are scoped by `ownerTokenHash` (workspace token hash), so briefs and sessions are never returned
across workspaces. Row-to-API mapping never exposes `owner_token_hash`. Optimistic concurrency uses a
`version` column on `briefs` and `interview_sessions`; update functions return a conflict when the
expected version is stale.

### AI integration

Two providers, selected by configuration:

- **Google Gemini (preferred)** via `@google/genai`, used when `GEMINI_API_KEY` is set and not a
  placeholder. Used for: developer request analysis (`runDeveloperAnalysisWithGemini`), interview start
  question (`startInterviewWithGemini`), client interview handover on link open
  (`ensureClientInteractionOnOpen`), and client interview turns (`continueClientInterviewWithGemini`).
  Model: `GEMINI_MODEL` or default `gemini-3.5-flash-lite`.
- **NVIDIA NIM (fallback)** via `callNvidiaNimJson` (chat completions, JSON mode, default base URL
  `https://integrate.api.nvidia.com/v1`, default model `nvidia/nemotron-3.5-bolt-e4b`, default timeout
  30 s, analysis timeout 60 s). Used for: project request analysis (`analyzeProjectRequest`), clarification
  answer processing (`processClarificationAnswers`), interview start question
  (`startInterviewQuestion`), and interview turn evaluation (`evaluateInterviewTurn`). Used when Gemini
  is not configured.

Provider parity is enforced by tests (`backend/tests/providerParity.test.js`).

Gemini client interactions are stateful: the developer analysis runs in its own interaction; the client
interview uses a `store: true` interaction per session, chained across turns via
`previous_interaction_id`. Interaction expiry (404/410/"expired") triggers recovery by reloading the
handover context, persisted turns and the shared knowledge library.

The developer-to-client handover (`buildDeveloperToClientHandover`) explicitly separates:

- `originalClientRequest` (verbatim),
- `gapRegistry` (deterministic gap ids),
- `latestApprovedBrief`,
- `confirmedRequirements` (original + clarified facts),
- `proposedUnapprovedSuggestions`,
- `unresolvedQuestionsAndMissingInfo` (unclear, missing, high-priority clarification questions),
- `intakeConstraints`,
- `developerConversationContext`,
- `sharedReasoningLessons` (knowledge library entries used as transferable reasoning guidance only,
  never as mandatory rules).

Heavy library content is stripped from stored handover context
(`stripHeavyLibraryForStorage`).

### Knowledge library

Backend-only tables (`training_batches`, `training_projects`, `training_evaluations`, `knowledge_lessons`,
`knowledge_lesson_sources`, `training_system_controls`) hold a training corpus, evaluations and an
immutable knowledge lesson library. The library files (v1: 101 lessons — 30 general, 71 domain;
v2: 90 lessons — 28 general, 62 domain) consolidated to 90 active lessons, which is the enforced
minimum (`EXPECTED_ACTIVE_LESSONS = 90`). `loadFullKnowledgeLibrary` loads all active lessons; the expected
minimum is 90 (`EXPECTED_ACTIVE_LESSONS`); loading fewer fails closed (`KNOWLEDGE_LIBRARY_INCOMPLETE`).
The library is injectable (`knowledgeRepository`) and can be disabled via the
`knowledge_retrieval_enabled` control flag. The training pipeline (distiller, evaluator,
independentValidator, trainer) is available in `backend/src/training/`.

## 4. Authentication and Authorization

- **Workspace token:** the frontend generates a UUID v4 and stores it in localStorage
  (`briefready_workspace_token`); it is sent as the `X-Workspace-Token` header. The backend validates
  UUID v4 format, hashes the token (SHA-256), and attaches only the hash as `req.ownerTokenHash`.
  All brief/interview-management routes require this header; `GET /api/health` and public interview
  routes do not.
- **Interview token:** a 256-bit random URL-safe token is generated per interview session; only its
  SHA-256 hash is stored. Public interview routes validate token format and look up the session by hash.
  Tokens are never logged or echoed in API responses (the create-interview response returns the raw
  token once, in the relative `interviewUrl`).
- **Data isolation:** all brief reads/updates are scoped by `ownerTokenHash`; interview sessions are
  reachable only via their token. Supabase Row Level Security is enabled on `briefs` and
  `interview_sessions`; the backend uses the service role key.

## 5. Request/Response Flow (summary)

1. Freelancer submits a request (`POST /api/analyze`) with the raw request and optional intake context.
2. Backend validates, runs the developer analysis, validates the AI result (grounding, duplicates,
   ambiguity explanations, deliverable source references), and persists a brief.
3. Freelancer creates an interview link (`POST /api/briefs/:id/interview`); backend generates a token,
   creates a session with the first question, and returns `{ interviewUrl, session }`.
4. Client opens the link (`GET /api/interview/:token`): backend ensures a client interaction with the
   developer handover context, returns the current question with a plain-language explanation.
5. Client submits an answer (`POST /api/interview/:token/answer`): backend validates, evaluates the turn
   (answer assessment, extracted facts with evidence, gap evaluations, next question or completion), and
   persists the turn. The client sees the next question or the completion screen.
6. Interview finishes (`completed` or `needs_freelancer_review`). The freelancer reviews the report,
   resolves clarification questions, approves/dismisses pending suggestions, edits the brief, marks it
   reviewed, and records the project outcome.

## 6. Architectural Decisions (confirmed vs. inferred)

Confirmed by source and tests:

- Strict no-fabrication validation: every confirmed/unclear item must cite evidence; unclear items must
  include an ambiguity; missing items must include a reason; intake context is never treated as
  confirmed scope.
- Two separate AI "conversations" (developer analysis vs. client interview interaction), chained via
  `previous_interaction_id` for client turns.
- Deterministic gap registry with gap ids; gap resolution is tracked per gap (resolved/declined/
  deferred/unresolved) with evidence-scoped decision signals.
- Optimistic concurrency via version columns on briefs and interview sessions.
- Idempotency support for client interview answers (Idempotency-Key header or body).
- AI envelope version 2 with prototype-pollution protection and bounded extensions.
- Fallback provider (NVIDIA NIM) preserved when Gemini is not configured.
- Dialog focus management added to workspace dialogs (initial focus, Tab wrap, Escape, focus restore,
  scroll lock) via a shared hook; nested/overlapping dialogs are not fully trapped (known limitation).

Reasonable explanations inferred from implementation (not separately recorded decisions):

- Storing the workspace token in localStorage and the interview URL cache in localStorage; moving to an
  httpOnly cookie requires backend changes.
- Returning relative interview URLs; production hosts must rewrite `/interview/*` to the SPA.
- The clarification-question answer UI component exists but is not currently rendered.

## 7. Existing vs. Proposed Future Architecture

Existing (delivered):

- React SPA frontend + Node/Express backend + Supabase (PostgreSQL) + Gemini/NVIDIA NIM AI.
- Freelancer workspace, intake, analysis, interview links, public client interview, final report,
  editable brief, dashboard metrics, outcomes, client history (saved briefs).
- Backend-only training/knowledge tables and pipeline scripts.

Proposed future (from the original Round 1 proposal / roadmap, not implemented):

- Permission-controlled autonomous AI assistant (assistant mode per inquiry, price/deadline discussion
  within freelancer-approved limits, capability allow-list, escalation).
- Autonomous request intake channels with monitoring and notifications.
- Outcome pattern analysis across client history.
- Workspace token migration to an httpOnly cookie.
- Full nested-dialog focus trapping.
- Production deployment configuration and hosting.

See [`ROUND_1_COMPLIANCE.md`](ROUND_1_COMPLIANCE.md) for the requirement-by-requirement status.
