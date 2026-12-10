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

Backend variables are read from `backend/.env` (see `backend/.env.example`). The frontend uses
`frontend/.env` only for `VITE_API_BASE_URL` (see `frontend/.env.example`).

Backend variables:

Required:

- `SUPABASE_URL` — Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY` — backend-only; used for database access (never in the frontend)
- `AUTH_JWT_SECRET` — required; strong random value used to sign and verify session JWTs
- At least one AI provider: `GEMINI_API_KEY` (preferred) or `NVIDIA_NIM_API_KEY`

Optional (defaults shown):

- `PORT` (default 3001)
- `FRONTEND_URL` (production frontend origin for CORS; optional), `CLIENT_ORIGIN` (legacy CORS origin), `http://localhost:5173` is always allowed for local development
- `NODE_ENV`
- `GEMINI_MODEL` (default `gemini-3.5-flash-lite`)
- `NVIDIA_NIM_BASE_URL` (default `https://integrate.api.nvidia.com/v1`)
- `NVIDIA_NIM_MODEL` (default `nvidia/nemotron-3.5-bolt-e4b`)
- `NVIDIA_NIM_TIMEOUT_MS` (default 30000; analysis timeout is 60000)

Frontend variable (optional; default `http://localhost:3001`; read by Vite at build time):

- `VITE_API_BASE_URL`

The Gemini path is enabled only when `GEMINI_API_KEY` is set and does not start with `your_`.

## 3. Local Setup

1. Copy the backend example: `cp backend/.env.example backend/.env` (do not commit `.env`). The
   frontend needs no `.env` unless you want to override `VITE_API_BASE_URL`; in that case copy
   `frontend/.env.example` to `frontend/.env`.
2. Install dependencies:

   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```

3. Apply the SQL migrations in `backend/supabase/migrations/` (001–009) to the Supabase project, using
   the Supabase CLI or the Supabase SQL editor. Migration `007` adds `owner_user_id` and per-user RLS
   policies; migration `008` creates the `users` table for the custom email/password auth system.
4. Custom authentication is email/password with argon2id password hashing. No Supabase Auth email
   provider is required.
5. From the repository root, start both services with one command:

   ```bash
   npm run dev
   ```

   The API listens on `http://localhost:3001` (or `PORT`) and Vite on `http://localhost:5173`. The
   command checks dependencies and environment configuration, reports missing keys, refuses to start
   when a port is occupied, prefixes output with `[api]`/`[web]`, and stops both services on Ctrl+C.
   To run a service alone, use `npm run dev:backend` or `npm run dev:frontend`.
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
- `007_add_auth_ownership_and_rls.sql` — adds `briefs.owner_user_id` (FK to `auth.users`,
  corrected to `public.users` by `009`),
  makes the legacy `owner_token_hash` nullable, and creates the per-user RLS policies for `briefs`
  and `interview_sessions`. It also revokes all `anon` access to both tables.
- `008_create_users_table.sql` — creates the `public.users` table (id, unique email, argon2id
  password_hash) for the custom email/password auth system. Only the service role can access it.
- `009_fix_briefs_owner_user_id_fk.sql` — repoints `briefs.owner_user_id` at `public.users(id)`
  (custom auth users), since Supabase Auth is removed from the app.

RLS is enabled on `public.briefs` and `public.interview_sessions`. The backend accesses the database
with the service role key (which bypasses RLS) and independently filters every query by the verified
freelancer identity from the session JWT. The policies are defense in depth for any client that
reaches PostgREST directly with a freelancer access token. `service_role` must never be shipped to
the browser. The `public.users` table (migration `008`) is accessed only through the service role
client; no anon/authenticated access is granted to it.

### Applying migration 007 in production

1. Back up the database (or confirm point-in-time recovery) before applying it.
2. Run `007_add_auth_ownership_and_rls.sql` in the Supabase SQL editor, or via `supabase db push`.
   It is idempotent and safe to re-run.
3. Existing rows keep `owner_user_id = NULL`. They are intentionally unreachable, because no account
   ever owned them. Archive or delete them deliberately; do not assign them to an account.
4. New rows written by the application always include `owner_user_id`.

### Verifying real Supabase isolation (not covered by mocked tests)

The automated tests use an in-process repository. They prove the HTTP authorization layer, not the
database. To verify the database policies against the real project:

1. Create two users (A and B) through the app or the Supabase dashboard.
2. As A, create one brief through the API. Note its `id`.
3. In the SQL editor, confirm ownership:

   ```sql
   SELECT id, owner_user_id FROM public.briefs WHERE id = '<brief-id>';
   ```

4. Sign in as A and call PostgREST directly with A's access token:

   ```bash
   curl "$SUPABASE_URL/rest/v1/briefs?select=id" \
     -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $USER_A_ACCESS_TOKEN"
   ```

   Expect A's brief to be returned.

5. Repeat with B's access token. Expect an empty array, and a `404`/empty result for the brief id.
6. Confirm the anonymous role has no access:

   ```bash
   curl "$SUPABASE_URL/rest/v1/briefs?select=id" -H "apikey: $SUPABASE_ANON_KEY"
   ```

   Expect `401`/`permission denied`.
7. Confirm the service role is never present in frontend build output:

   ```bash
   grep -r "SUPABASE_SERVICE_ROLE_KEY" frontend/dist || echo "not present"
   ```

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

   - CORS restricted to explicit origins: `http://localhost:5173` plus `FRONTEND_URL` (the deployed frontend origin).
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `AUTH_JWT_SECRET` set (database access and custom auth sessions).
   - An AI provider configured: `GEMINI_API_KEY` (preferred) or `NVIDIA_NIM_API_KEY`
     (+ `NVIDIA_NIM_BASE_URL`, `NVIDIA_NIM_MODEL`, `NVIDIA_NIM_TIMEOUT_MS` as needed).
   - `PORT` set if the backend should listen on a specific port.

### Render blueprint

A `render.yaml` is committed at the repository root defining the frontend as a Render static site
(root directory `frontend`, build command `npm install && npm run build`, publish directory `dist`)
with `VITE_API_BASE_URL` set to the deployed backend origin.

### Deployed URLs (verified)

- Frontend: `https://briefready-forntend.onrender.com`
- Backend: `https://briefready-uo7g.onrender.com`

Backend health check: `GET https://briefready-uo7g.onrender.com/api/health` returns
`{ "status": "ok", "service": "briefready-backend", ... }`.

The deployed backend must have `FRONTEND_URL` set to the deployed frontend origin
(`https://briefready-forntend.onrender.com`) for cross-origin browser requests from the
frontend to receive the correct `Access-Control-Allow-Origin` response.

The frontend is served as a static SPA with fallback to `index.html` (client interview routes such as
`/interview/<token>` are relative paths). The frontend build must be produced with
`VITE_API_BASE_URL` pointing at the backend origin (default `http://localhost:3001` for local
development).

## 7. Troubleshooting

| Symptom | Likely cause / resolution |
| --- | --- |
| `503 DB_NOT_CONFIGURED` | `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` missing or misconfigured. |
| `503 AI_NOT_CONFIGURED` | No AI provider enabled; set `GEMINI_API_KEY` or `NVIDIA_NIM_API_KEY`. |
| `503 KNOWLEDGE_LIBRARY_INCOMPLETE` | The knowledge library has fewer than the required 90 active lessons; load/consolidate the lesson data. |
| `401 AUTH_REQUIRED` | The request has no `Authorization: Bearer` token; sign in first. |
| `401 INVALID_SESSION` | The access token was rejected or has expired; the frontend refreshes with the refresh token, then returns to sign-in. |
| `503 AUTH_NOT_CONFIGURED` | `SUPABASE_URL` or `AUTH_JWT_SECRET` is missing on the backend. |
| `409 EMAIL_TAKEN` | An account with that email already exists; sign in instead. |
| `401 INVALID_CREDENTIALS` | Email or password is incorrect. |
| Frontend cannot reach the API | Set `VITE_API_BASE_URL` to the backend origin before running the frontend build/dev server. |
| Client interview link expired | Links expire after the configured `expiresInDays` (default 14, max 30). |
| Knowledge retrieval disabled | Set the `knowledge_retrieval_enabled` control flag to true in the training control table. |

## 8. Security Notes

- Only variable names are documented here; no credentials are stored in this repository.
- `.env` files must not be committed.
- Identity comes only from a verified custom-auth access token (JWT signed with `AUTH_JWT_SECRET`,
  verified for signature, expiry, issuer and audience). Ownership ids in a
  request body or custom headers are ignored.
- Passwords are hashed with argon2id; only the hash is stored (in the `users` table).
- Interview tokens are stored as SHA-256 hashes and grant access only to one interview's public view.
- Legacy `owner_token_hash` values are retained only for auditability and no longer authenticate anyone.
- CORS is restricted to the configured client origin.
- Service role keys are used only server-side (backend), never in the frontend.
