# Setup and Deployment

This document describes how to run the delivered application locally and what is required in a
deployment. It does not contain any credential values.

## 1. Prerequisites

- Node.js (with npm).
- A Supabase project (PostgreSQL) with the SQL migrations applied.
- At least one AI provider available (Gemini or NVIDIA NIM), or the AI functions will be injected by
  tests. Without a configured provider, AI-dependent endpoints (`POST /api/analyze`, interview start
  and turn evaluation, clarification processing) fail with `503 AI_NOT_CONFIGURED`.

## 2. Environment Variables (names only)

Backend variables are read from the working directory's `.env` (see `.env.example`):

- `PORT` (default 3001)
- `CLIENT_ORIGIN` (CORS origin; default `http://localhost:5173`)
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` (declared in `.env.example`; not consumed by the backend code)
- `SUPABASE_SERVICE_ROLE_KEY`
- `NVIDIA_NIM_API_KEY`
- `NVIDIA_NIM_BASE_URL` (default `https://integrate.api.nvidia.com/v1`)
- `NVIDIA_NIM_MODEL` (default `nvidia/nemotron-3.5-bolt-e4b`)
- `NVIDIA_NIM_TIMEOUT_MS` (default 30000; analysis timeout is 60000)
- `GEMINI_API_KEY`
- `GEMINI_MODEL` (default `gemini-3.5-flash-lite`)
- `NODE_ENV`

Frontend variable (read by Vite at build time):

- `VITE_API_BASE_URL`

The Gemini path is enabled only when `GEMINI_API_KEY` is set and does not start with `your_`.

## 3. Local Setup

1. Copy the template: `cp .env.example .env` (from the repository root; do not commit `.env`).
2. Install dependencies:

   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```

3. Apply the SQL migrations in `backend/supabase/migrations/` (001–006) to the Supabase project, using
   the Supabase CLI or the Supabase SQL editor.
4. Start the backend:

   ```bash
   cd backend
   npm run dev
   ```

   The backend listens on `http://localhost:<PORT>` (default 3001).
5. Start the frontend (new terminal):

   ```bash
   cd frontend
   npm run dev
   ```

   The Vite dev server listens on `http://localhost:5173` (configurable via `server.port`).

6. Verify: `curl http://localhost:3001/api/health` returns
   `{ "status": "ok", "service": "briefready-backend", ... }`.

The frontend uses `VITE_API_BASE_URL` (default `http://localhost:3001`) as the API base URL.

## 4. Database Setup

The backend requires the Supabase tables. Migrations:

- `001_create_briefs.sql` — `public.briefs` (with index and RLS).
- `002_add_version_column.sql` — brief version column for optimistic concurrency.
- `003_add_interview_sessions.sql` — `public.interview_sessions` (status check constraint,
  interview token hash, max_turns default 12).
- `004_add_project_outcomes.sql` — outcome columns and `first_opened_at`.
- `005_add_training_knowledge.sql` — training tables, knowledge lessons, control flags, immutability
  triggers.
- `006_add_gemini_interactions.sql` — Gemini interaction tracking columns on briefs and interview
  sessions.

RLS is enabled on `public.briefs` and `public.interview_sessions`; the backend accesses the
database with the service role key.

## 5. Running Tests

Backend (Node built-in test runner):

```bash
cd backend && npm test
```

Frontend (Node built-in test runner):

```bash
cd frontend && npm test
```

Frontend production build:

```bash
cd frontend && npm run build
```

See [Testing](TESTING.md) for details.

## 6. Production Build and Deployment

1. Build the frontend:

   ```bash
   cd frontend && npm run build
   ```

   Output: static files in `frontend/dist/`.

2. Serve the frontend from a host (or a static server) that rewrites unknown paths to `index.html`
   (SPA fallback). This is required because client interview links are relative paths like
   `/interview/<token>` and the client interview page is an SPA route.

3. Deploy the backend as a Node.js/Express service. Requirements:

   - CORS restricted to `CLIENT_ORIGIN` (the frontend origin).
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set (database reachable).
   - An AI provider configured: `GEMINI_API_KEY` (preferred) or `NVIDIA_NIM_API_KEY`
     (+ `NVIDIA_NIM_BASE_URL`, `NVIDIA_NIM_MODEL`, `NVIDIA_NIM_TIMEOUT_MS` as needed).
   - `PORT` set if the backend should listen on a specific port.

No deployment configuration files are committed; the deployment must be provisioned externally.

## 7. Troubleshooting

| Symptom | Likely cause / resolution |
| --- | --- |
| `503 DB_NOT_CONFIGURED` | `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` missing or misconfigured. |
| `503 AI_NOT_CONFIGURED` | No AI provider enabled; set `GEMINI_API_KEY` or `NVIDIA_NIM_API_KEY`. |
| `503 KNOWLEDGE_LIBRARY_INCOMPLETE` | The knowledge library has fewer than the required 90 active lessons; load/consolidate the lesson data. |
| `401 WORKSPACE_TOKEN_REQUIRED` | Workspace API calls need the `X-Workspace-Token` header; the frontend sets it automatically using its stored workspace token. |
| `401 INVALID_WORKSPACE_TOKEN` | The workspace token is not a UUID v4. |
| Frontend cannot reach the API | Set `VITE_API_BASE_URL` to the backend origin before running the frontend build/dev server. |
| Client interview link expired | Links expire after the configured `expiresInDays` (default 14, max 30). |
| Knowledge retrieval disabled | Set the `knowledge_retrieval_enabled` control flag to true in the training control table. |

## 8. Security Notes

- Only variable names are documented here; no credentials are stored in this repository.
- `.env` files must not be committed.
- Interview tokens are stored as SHA-256 hashes; workspace tokens are sent per request and hashed before
  storage.
- CORS is restricted to the configured client origin.
- Service role keys are used only server-side (backend), never in the frontend.
