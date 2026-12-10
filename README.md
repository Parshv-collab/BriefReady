# BriefReady

**BriefReady — Turning Client Requests into Clear Project Requirements.**

BriefReady is an AI-assisted client clarification and freelancer workspace. Freelancers paste a raw client
request; BriefReady analyses it, separates confirmed requirements from unclear wording and missing
decisions, and prepares a shareable client interview. The client answers one plain-language question at
a time; when the interview finishes, the freelancer receives a structured report and an editable project
brief, and can track outcomes on a dashboard.

BriefReady is built for freelancers who need to turn an informal client message into a scope both sides
can agree on, without inventing requirements. The application is fully implemented and covered by
automated tests; external services (Supabase, one AI provider) must be configured for live use.

Screenshots of the finished interface are in [`submission/screenshots/`](submission/screenshots), and the
Round 2 report is `BriefReady_Round_2_Project_Report.pdf` in the repository root.

## Original Problem Statement

Freelancers and small teams often receive project requests by chat or email. A request may leave out the
pages, features, content, deadline or definition of done. Guessing these details can leave the client
and builder expecting different results. For example, "Build a modern website quickly" does not say how
many pages are needed, what the site must do, who will provide the content or what "quickly" means. Those
details should be clarified before work begins, not silently invented by a tool. The expected outcome is
that teams deliver a working website that turns one pasted request into an editable brief, showing what
is confirmed and what needs the client's answer without presenting assumptions as facts.

## Target Users

- **Freelancers and small service providers** (website developers, UI/UX designers, solo consultants, no-code builders, small teams) who scope and deliver projects and need a single workspace to track requests, interviews and outcomes.
- **Clients** (founders, sole proprietors, small businesses, non-technical decision makers) who interact only through a clean, browser-based interview link, with no account and no technical knowledge required.

## Why the Problem Matters

Unstructured early communication causes mismatched expectations, repetitive clarification messages,
inaccurate price estimates, unpaid unplanned work (scope creep), project delays and disputes over final
deliverables. Resolving business rules, operational constraints and responsibilities before work begins
is dramatically faster and less costly than discovering them mid-project.

## Proposed Solution

BriefReady is a two-sided AI clarification platform:

1. **Freelancer Preparation** — the freelancer pastes the client's original request message. The AI
   analyses the text, identifies immediate gaps, and asks the freelancer a brief set of initial
   clarification questions to capture boundaries, preferences and context.
2. **Adaptive Client Interview** — BriefReady generates a private, shareable interview link. When the
   client opens the link, the AI conducts a conversational interview in plain language, adapting each
   follow-up question to the client's previous answers and explaining technical concepts without jargon.
3. **Structured Report & Workspace Management** — once the interview concludes, the freelancer receives a
   structured report separating confirmed requirements, unresolved decisions and potential
   contradictions, alongside an editable project brief, tracked in a central dashboard.

The original proposal also required: strict separation of confirmed details from unresolved information
(no fabrication), preservation of the original request verbatim, plain-language client communication,
and protection of private interview links and per-workspace data isolation. These rules are enforced in
the delivered application (see [`TECHNICAL_DECISIONS.md`](TECHNICAL_DECISIONS.md) and
[`ROUND_1_COMPLIANCE.md`](ROUND_1_COMPLIANCE.md)).

## How BriefReady Solves It

BriefReady solves the problem by separating what is confirmed from what is not, and forcing the client
to answer the unclarified parts before work is estimated or started:

1. **The analysis step pins down verifiable facts.** Every confirmed requirement, unclear item and
   missing topic must cite a verbatim source (a source quote or clause index); nothing is invented.
2. **Clarifications and questions route to the client.** High-priority clarification questions,
   missing topics and unclear items are surfaced to the freelancer first, then to the client through
   the interview.
3. **The interview collects plain-language answers.** Each answer is assessed (clear/vague/
   contradictory/incomplete), extracts facts with evidence provenance, and reconciles gaps on
   completion instead of letting the interview finish while important questions remain open.
4. **The report and editable brief make decisions explicit.** The freelancer approves/dismisses
   suggestions, edits the brief and deliverables (with provenance validation), marks the brief
   reviewed, and records the project outcome.

## Main Features Promised in Round 1

MVP (Competition) features, per the original proposal:

- Freelancer dashboard with pipeline stages and status indicators.
- Request intake with verbatim original message storage.
- AI request analysis that detects missing functional, content and timeline details.
- Freelancer clarification questions (2–4) before the client link is generated.
- Private shareable client interview links (no client signup).
- Adaptive client interviewing (one question at a time, dynamic follow-ups).
- Plain-language explanations of technical concepts during the client interview.
- Final project report: confirmed requirements, contradictions and open items.
- Editable project brief draft.
- Deliverables checklist.
- Unresolved questions list.
- Basic client history (repeat requests linked to past requests, transcripts and proposal outcomes).
- Accepted / declined proposal tracking with client-stated rejection reasons.

Future scope (explicitly not part of Round 2 commitments): autonomous AI assistant (permission-controlled
assistant mode, price/deadline discussion within freelancer-approved limits, outcome pattern analysis).

## Features Currently Delivered

Delivered and supported by automated tests:

- Freelancer workspace (dashboard, intake, brief workspace with report / interview / evidence / brief tabs).
- Request analysis with strict evidence grounding (every confirmed/unclear item cites a verbatim source
  quote or clause index; unclear items record an ambiguity; missing items record a topic and reason).
- Prioritised clarification questions (high/medium/low) targeting unclear findings, missing findings or
  intake-context fields.
- Client interview link creation, reuse of an open session, and regeneration (regeneration replaces the
  open session).
- Public client interview page: one question at a time, plain-language explanation for each question,
  answer submission with idempotency and version-conflict handling, progress indicator.
- Interview turn evaluation with answer assessment (clear/vague/contradictory/incomplete), extracted
  facts with evidence provenance, gap resolution tracking (resolved/declined/deferred/unresolved),
  contradiction detection, and completion rules that route unresolved items to
  `needs_freelancer_review` instead of silently completing.
- Final report with confirmed requirements, open questions, AI recommendations and additional insights.
- Editable brief (title, summary, deliverables checklist) with manual edits, optimistic concurrency
  (version conflicts), deliverable provenance validation, pending suggestion approval/dismissal.
- Project outcomes: mark a project converted or rejected; rejected projects require a rejection reason
  (budget_disagreement, timeline_disagreement, chose_another_provider, requirements_unsuitable,
  stopped_responding, other) and an optional note.
- Dashboard metrics: overview counters, funnel, rejection breakdown, pipeline status per project.
- Client history: saved briefs list per workspace; interview URL cache for open sessions.
- Account isolation: every brief belongs to the signed-in freelancer account; another account cannot
  list, read, edit, share or delete it. Client interview links are independent of accounts.

The interface is a single design system (warm paper surfaces, deep-teal brand, serif headings) shared by
the freelancer workspace and the client interview, with responsive layouts for desktop, tablet and
mobile. Primary screens — sign-in, sign-up, dashboard, intake, report, interview management, evidence,
editable brief and the client interview — were rendered and inspected in a real browser at 1440×900,
834×1112 and 390×844.

Not every planned capability is complete. The genuine gaps are listed under
[Known Limitations](#known-limitations-and-future-improvements); [`ROUND_1_COMPLIANCE.md`](ROUND_1_COMPLIANCE.md)
records the requirement-by-requirement status.

## End-to-End Workflow

1. Freelancer opens **New Request**, pastes the client's original request (10–8000 characters) plus
   optional intake context and a client label, and clicks **Analyze Request**.
2. The backend analyses the request, stores a brief, and the workspace opens to the **Final Requirements
   Report**.
3. Freelancer creates a client interview link for the brief (**Copy Link**), reuses the open session,
   or regenerates a new link (**regeneration replaces the open session**).
4. The client opens the link in a browser (no login) and answers one plain-language question at a time.
5. When the interview completes (or cannot complete without the freelancer's decision), the session is
   stored as `completed` or `needs_freelancer_review`.
6. The freelancer reviews the **Final Requirements Report**, resolves clarification questions,
   approves or dismisses pending suggestions, edits the **Editable Brief & Checklist**, and marks the
   brief reviewed.
7. The project outcome can be set to **Converted** or **Rejected** (with a rejection reason for
   rejections), and all data is listed on the **Dashboard** and in the workspace history.

## Architecture Overview

- **Frontend:** React 19 + Vite + Tailwind CSS. Renders the freelancer workspace (dashboard, intake,
  brief workspace) and the standalone public client interview page at `/interview/:token`.
- **Backend:** Node.js + Express. REST API under `/api`, request validation with Zod, centralized
  error handling, CORS restricted to the configured client origin, and rate limiting.
- **Database:** PostgreSQL via Supabase (service-role access from the backend only). Tables: `briefs`,
  `interview_sessions`, plus backend-only training tables (`training_*`, `knowledge_lessons`,
  `knowledge_lesson_sources`).
- **AI:** Google Gemini Interactions API (stateful developer analysis, interview start question, client
  link handover and client turns, with a shared 90-lesson reasoning library) when `GEMINI_API_KEY` is set;
  NVIDIA NIM (chat completions, JSON mode) as fallback for analysis, clarification processing,
  interview start question and turn evaluation.
- **Auth model:** each freelancer signs up and signs in with a Supabase Auth account. The backend
  exchanges credentials through `/api/auth/*`, returns the session tokens to the browser, and verifies
  the `Authorization: Bearer <access token>` header on every protected route. Ownership comes only from
  that verified identity (`briefs.owner_user_id`), never from client-supplied ids. Row Level Security
  policies back the same rule for direct PostgREST access. Client interview links use unguessable
  256-bit tokens, stored as SHA-256 hashes, and need no freelancer account.

Details: [`ARCHITECTURE.md`](ARCHITECTURE.md), [`DATA_MODEL.md`](DATA_MODEL.md),
[`API_REFERENCE.md`](API_REFERENCE.md).

## Technology Stack

- Frontend: React 19, Vite 6, Tailwind CSS 4.
- Backend: Node.js, Express 4, Zod 3, `@supabase/supabase-js`, `@google/genai`, `express-rate-limit`, `cors`, `dotenv`.
- Database: PostgreSQL (Supabase).
- AI: Google Gemini (`gemini-3.5-flash-lite` by default) and NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b` by default).

## Prerequisites

- Node.js (with npm).
- A Supabase project (PostgreSQL) with migrations `001`–`007` applied.
- Supabase Auth enabled (email/password provider) with `SUPABASE_URL` and `SUPABASE_ANON_KEY` set on the
  backend. The first account can be created from the signup screen.
- At least one AI provider configured, or the corresponding AI functions can be injected by tests.

## Local Installation

1. Copy the environment template and fill in variable names only (never commit `.env` files):
   ```bash
   cp .env.example .env
   ```
   The backend loads `.env` from the current working directory; the frontend reads
   `VITE_API_BASE_URL` at build time.
2. Install dependencies:
   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```
3. Apply the SQL migrations in `backend/supabase/migrations/` to your Supabase project
   (`supabase db push` or the Supabase SQL editor). Migration `007` adds account ownership and the
   per-user RLS policies; apply it before starting the backend for the first time.
4. From the repository root, start both services with one command:
   ```bash
   npm run dev
   ```
   This starts the Express API (port 3001) and the Vite frontend (port 5173), checks that the
   dependencies and environment are present, reports missing configuration, and stops both processes
   on Ctrl+C. Open <http://localhost:5173> and create your account from the signup screen.

## Environment Variables (names only)

Backend: `PORT`, `CLIENT_ORIGIN`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (used by the backend for Supabase Auth),
`SUPABASE_SERVICE_ROLE_KEY`, `NVIDIA_NIM_API_KEY`, `NVIDIA_NIM_BASE_URL`, `NVIDIA_NIM_MODEL`,
`NVIDIA_NIM_TIMEOUT_MS`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `NODE_ENV`.

Frontend: `VITE_API_BASE_URL`.

## Development Commands

From the repository root, start the whole application:
```bash
npm run dev
```

The API listens on `http://localhost:3001` and the frontend on `http://localhost:5173`. The command
validates that `backend/node_modules` and `frontend/node_modules` exist, warns about missing
environment configuration, refuses to start if either port is already occupied, prefixes each
service's output with `[api]` / `[web]`, and shuts both services down when you press Ctrl+C.

Individual services remain available as optional alternatives:

| Command | Purpose |
| --- | --- |
| `npm run dev:backend` | Express API only |
| `npm run dev:frontend` | Vite frontend only |
| `npm run build` | Production build of the frontend |
| `npm start` | Start the API without the dev watcher |
| `npm test` | Backend then frontend test suites |

## Testing Commands

Backend (Node built-in test runner):
```bash
cd backend && npm test
```

Frontend (Node built-in test runner) and production build:
```bash
cd frontend && npm test && npm run build
```

Verify the health endpoint:
```bash
curl http://localhost:3001/api/health
```

## Production Build Instructions

```bash
cd frontend && npm run build
```
The build outputs static files to `frontend/dist/`. Serve the backend separately; in production the
frontend host must serve the SPA and rewrite `/interview/*` requests to `index.html` (SPA fallback),
because client interview links are relative (`/interview/<token>`) and the client page is an SPA route.

## Deployment Overview

- The backend is a Node.js/Express server; no deployment configuration is committed.
- CORS is restricted to `CLIENT_ORIGIN` (default `http://localhost:5173`).
- The database must be reachable via `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- AI providers must be configured via `GEMINI_API_KEY` (preferred) or `NVIDIA_NIM_API_KEY`.
- The frontend must be served by a host with SPA fallback for `/interview/*`.

## Repository Structure

```text
.
├── backend/
│   ├── src/            # Express app, routes, schemas, services, validators, db, training
│   ├── supabase/migrations/  # SQL migrations 001–007 (007 = auth ownership + RLS)
│   └── tests/          # Node test runner suite
├── frontend/
│   ├── src/            # React app, components, API client, utils
│   ├── tests/          # Frontend test suite
│   └── dist/           # Production build output (generated)
├── scripts/dev.mjs    # Root `npm run dev` orchestration
├── submission/        # Round 2 report source and browser screenshots
├── *.md               # Root-level documents (README, judge-facing docs)
└── knowledge_library/ # Knowledge library data (consolidated_lessons_v2.json)
```

## Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md)
- [`DATA_MODEL.md`](DATA_MODEL.md)
- [`API_REFERENCE.md`](API_REFERENCE.md)
- [`USER_GUIDE.md`](USER_GUIDE.md)
- [`SETUP_AND_DEPLOYMENT.md`](SETUP_AND_DEPLOYMENT.md)
- [`TESTING.md`](TESTING.md)
- [`TECHNICAL_DECISIONS.md`](TECHNICAL_DECISIONS.md)
- [`ROUND_1_COMPLIANCE.md`](ROUND_1_COMPLIANCE.md)
- [`ROUND_2_SUBMISSION.md`](ROUND_2_SUBMISSION.md)

## Known Limitations and Future Improvements

**Implemented, but requires external configuration**

- Persistence requires a Supabase project with migrations `001`–`007` applied.
- Sign-in, sign-up, refresh and sign-out require `SUPABASE_ANON_KEY` on the backend. Without it the API
  returns `503 AUTH_NOT_CONFIGURED` and no account can be created; this is a configuration state, not a
  UI defect.
- AI analysis and interview turns require `GEMINI_API_KEY` (preferred) or `NVIDIA_NIM_API_KEY`.
  Without either, AI endpoints return `503 AI_NOT_CONFIGURED`.
- The proposal assumed "no integrations are required"; the delivered product intentionally uses
  Supabase for persistence/auth and one AI provider. The automated suite exercises both through
  injected fakes, so it needs no live services.

**Implemented but not yet verified against the hosted service**

- Row Level Security policies in migration `007` are defined and covered by the ownership tests at the
  application layer, but they have not been exercised against a live Supabase project. The two-account
  verification procedure is documented in [`SETUP_AND_DEPLOYMENT.md`](SETUP_AND_DEPLOYMENT.md).
- Live Supabase Auth (hosted email/password provider) and live Gemini/NVIDIA NIM responses are not part
  of the automated suite.

**Not implemented**

- Detection of vague terms such as "modern", "simple" or "ASAP" as explicit keyword rules. Vague intake
  context (for example a vague target audience) is detected; free-text adjectives are not classified by a
  dedicated rule set.
- A rendered answer form for freelancer clarification questions. The component
  (`frontend/src/components/ClarificationsPanel.jsx`) and the API endpoint
  (`POST /api/briefs/:id/clarifications`) exist, but the panel is not mounted in the workspace; questions
  are reviewed through the report and addressed in the client interview.
- Shared focus scope for nested dialogs. Each dialog traps focus independently and restores it on close,
  but two dialogs open at once do not coordinate a single focus scope.
- Moving the session tokens from `localStorage` (`briefready_session`) to httpOnly cookies; this needs
  backend session support.
- Production deployment configuration (hosting, TLS, CDN, SPA rewrite) is not committed.

**Known edge cases**

- Legacy rows created before accounts existed have no `owner_user_id` and are intentionally unreachable
  through the API.
- The client link is only copyable in the browser that created it; after a completed interview the raw
  link is not shown again. Regenerating a link revokes the previous session.
- The in-memory interview URL cache is per browser, so a different device must regenerate a link.
