# API Reference

This is a reference of the REST API exposed by the backend. It is derived from
`backend/src/routes/briefs.js`, `backend/src/routes/interview.js`, the schema modules in
`backend/src/schemas/`, and the validators. All request/response bodies are JSON. Base URL in local
development: `http://localhost:3001/api` (port configurable via `PORT`).

**Auth:** every freelancer route requires `Authorization: Bearer <access token>`. The token is a
Supabase Auth session token issued by `POST /api/auth/login` (or `/api/auth/signup`), stored by the
frontend in localStorage under `briefready_session`, and verified server-side on every request. The
verified user id is the only ownership source; ids supplied in a body, query, or custom header are
never trusted. Missing, malformed, expired, or revoked tokens yield `401`.
Public interview routes, the `/api/auth/*` endpoints, and `GET /api/health` do not require a token.
Account A can never read, update, or act on account B's briefs, interviews, reports, or dashboard.

**Common responses:** success is `200`/`201` with the JSON body; errors use `{ "error": "<CODE>",
"message": "..." }` (validation errors may include a `details` field). Rate-limit responses are
`429 { "error": "RATE_LIMIT_EXCEEDED", "message": "..." }`.

**Rate limits:** general `/api` limit 60 requests/minute; `POST /api/analyze` 10/minute; `POST
/api/briefs/:id/clarifications` 10/minute (reuses the analyze limiter); `GET /api/interview/:token`
60/minute; `POST /api/interview/:token/answer` 20/minute.

## Endpoint Summary

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | none | Liveness probe. |
| POST | `/api/auth/signup` | none | Create a freelancer account; returns `{ user, session }`. |
| POST | `/api/auth/login` | none | Exchange email/password for `{ user, session }`. |
| POST | `/api/auth/refresh` | none (refresh token in body) | Rotate an expired access token. |
| GET | `/api/auth/session` | bearer | Return the verified `{ user }`. |
| POST | `/api/auth/logout` | bearer | Revoke the session server-side (`204`). |
| POST | `/api/analyze` | bearer | Analyze a client request and create a brief. |
| GET | `/api/dashboard` | bearer | Workspace metrics (overview, funnel, rejection breakdown, project pipeline). |
| GET | `/api/briefs` | bearer | List briefs owned by the signed-in account. |
| GET | `/api/briefs/:id` | bearer | Get one owned brief. |
| PATCH | `/api/briefs/:id` | bearer | Edit editable brief fields, deliverables, outcomes, review state. |
| POST | `/api/briefs/:id/clarifications` | bearer | Submit clarification answers and merge the clarified-information layer. |
| POST | `/api/briefs/:id/interview` | bearer | Create an interview link (or reuse with `regenerate:false`). |
| GET | `/api/briefs/:id/interview` | bearer | Get the latest interview session for an owned brief. |
| PATCH | `/api/briefs/:id/interview` | bearer | Record rejection of a pending interview suggestion. |
| GET | `/api/interview/:token` | none (token in path) | Public interview view: current question, history, status. |
| POST | `/api/interview/:token/answer` | none (token in path) | Submit an answer; idempotent. |
| GET | `/api/interview/:token` (finished session) | none | Public view including the client summary when the session finished. |

## Authentication Endpoints

All auth endpoints are rate-limited to 10 requests/minute and return `{ user, session }` on success,
where `session = { accessToken, refreshToken, expiresAt, tokenType }`.

### `POST /api/auth/signup`

Body (Zod `signUpSchema`): `{ "email": "...", "password": "..." }` (password 8–72 characters).

- `201` with `{ user, session, requiresEmailConfirmation: false }`.
- `201` with `{ user, session: null, requiresEmailConfirmation: true }` when the Supabase project
  requires email confirmation.
- `400 INVALID_SIGNUP_INPUT` for malformed input or a weak password.
- `409 EMAIL_TAKEN` when the account already exists.

### `POST /api/auth/login`

Body: `{ "email": "...", "password": "..." }`. Returns `200 { user, session }`.
`401 INVALID_CREDENTIALS` for a wrong email/password, `401 EMAIL_NOT_CONFIRMED` before confirmation.

### `POST /api/auth/refresh`

Body: `{ "refreshToken": "..." }`. Returns `200 { user, session }` with a fresh access token, or
`401 INVALID_SESSION` when the refresh token is no longer valid.

### `GET /api/auth/session`

Bearer token required. Returns `200 { user: { id, email } }`. Used by the frontend on page load to
validate a stored session.

### `POST /api/auth/logout`

Bearer token required. Revokes the session server-side and returns `204`. The token is rejected
immediately afterwards.

## Ownership Rules

- `POST /api/analyze` stores the brief under the verified user id (`owner_user_id`). Any `owner_user_id`,
  `ownerId`, or `userId` field in the body is rejected by the strict request schema.
- Reads and writes for another account's brief return `404` (the record is never confirmed to exist).
- Interview management routes (`/api/briefs/:id/interview`) first load the brief with the caller's
  ownership filter, so cross-account creation, reads, and suggestion actions all return `404`.
- Public interview endpoints are gated only by the interview token and return the minimum client view
  (no owner id, no client label, no findings, no report).

## 1. `GET /api/health`

No auth.

Response `200`:

```json
{ "status": "ok", "service": "briefready-backend", "timestamp": "2026-12-10T00:00:00.000Z" }
```

## 2. `POST /api/analyze`

Workspace token required. Body (strict, Zod `analyzeInputSchema`):

```json
{
  "originalRequest": "string (10–8000 chars, required)",
  "intakeContext": { "projectType": "...", "budget": "...", "deadline": "...", "targetAudience": "...", "mainObjective": "...", "existingMaterials": "...", "additionalNotes": "..." },
  "clientLabel": "string (nullable, max 120)"
}
```

Behavior: normalizes `intakeContext` (all fields optional, string or null, `.strict()` object), runs the
developer analysis (Gemini when enabled, otherwise the injected `analyzeWithAI`), validates and
assembles the result with `validateAndAssembleBrief` (strict evidence grounding, duplicate detection,
ambiguity explanations, clarification question targets), persists the brief, and returns the saved brief.

Errors: `400 INVALID_INPUT` (validation details included); `401 WORKSPACE_TOKEN_REQUIRED` /
`401 INVALID_WORKSPACE_TOKEN`; `429 RATE_LIMIT_EXCEEDED`.

Response `201`: the saved brief (same shape as `GET /api/briefs/:id`).

## 3. `GET /api/dashboard`

Workspace token required.

Response `200`: dashboard metrics computed by `computeDashboardMetrics` — overview counters, conversion
funnel, rejection breakdown (rejection reason counts), and per-project pipeline status.

Errors: `401`, `429`, `503 DB_NOT_CONFIGURED` / `503 DB_READ_FAILED`.

## 4. `GET /api/briefs`

Workspace token required.

Response `200`: `{ "briefs": [ ... ] }` — workspace-scoped brief summaries (list is scoped by
`owner_token_hash`).

Errors: `401`, `429`, `503`.

## 5. `GET /api/briefs/:id`

Workspace token required. `:id` must be a UUID (`uuidParamSchema`).

Errors: `400 INVALID_BRIEF_ID`; `401`; `404 BRIEF_NOT_FOUND`.

Response `200`: the brief.

## 6. `PATCH /api/briefs/:id`

Workspace token required. Body must match `patchBriefSchema` (strict; at least one editable field required;
a rejection reason is required when `outcomeStatus === "rejected"`; a rejection reason is only allowed
when `outcomeStatus === "rejected"`).

Editable fields:

| Field | Rules |
| --- | --- |
| `expectedVersion` | Integer >= 1; when provided and different from the stored version, `409 BRIEF_VERSION_CONFLICT`. |
| `title` | String, 1–120 chars; sets manual edit flag. |
| `summary` | String, 1–1000 chars; sets manual edit flag. |
| `clearPendingSuggestions` | Boolean; clears `editableBrief.pendingSuggestions`. |
| `deliverables` | Array (max 25) of deliverable updates: `{ id, title (2–200), requirementStatus: "confirmed", completionStatus: "not_started\|in_progress\|completed", sourceType: "original_request\|client_clarification\|ai_recommendation", sourceId, notes }`; `sourceId` is validated against persisted confirmed facts, clarified facts and interview recommendations (validated by `validateDeliverableSources`). |
| `clientLabel` | String or null (max 120). |
| `outcomeNotes` | String or null (max 1000). |
| `outcomeVerifiedAt` | ISO-8601 datetime or null. |
| `outcomeStatus` | `"converted"` or `"rejected"` or null. |
| `rejectionReason` | One of `budget_disagreement`, `timeline_disagreement`, `chose_another_provider`, `requirements_unsuitable`, `stopped_responding`, `other`, or null. |
| `rejectionNote` | String or null (max 500). |
| `briefReviewedAt` | ISO-8601 datetime or null. |

Errors: `400 INVALID_BRIEF_ID` / `400 INVALID_PATCH_BODY` (including the rejection invariant), `401`,
`404 BRIEF_NOT_FOUND`, `409 BRIEF_VERSION_CONFLICT`.

Response `200`: the updated brief.

## 7. `POST /api/briefs/:id/clarifications`

Workspace token required. Body (strict, Zod `clarificationsInputSchema`): `{ "expectedVersion": 1, "answers": [ { "questionId": "<uuid>", "answer": "string (1–1000 chars)" } ] }` with 1–12 answers. Each `questionId` must reference an existing clarification question that has not already been answered. Processing calls the clarification AI function and merges the result through `validateAndMergeClarificationResult`; updated `clarificationAnswers`, `clarifiedFacts`, `followUpQuestions` and the editable brief (including new deliverables sourced from clarified facts) are persisted.

Errors: `400 INVALID_BRIEF_ID` / `400 INVALID_CLARIFICATIONS_INPUT` (bad shape, unknown/already-answered `questionId`), `401`, `404 BRIEF_NOT_FOUND`, `409 BRIEF_VERSION_CONFLICT`.

Response `200`: the updated brief.

## 8. `POST /api/briefs/:id/interview`

Workspace token required. Body (strict, Zod `createInterviewInputSchema`): `{ "regenerate": boolean, "expiresInDays": 1–30 }`. Behavior:

- If `regenerate: false` and an open session (pending/in_progress, not expired) exists for the brief, it
  returns `200 { "session": <existing open session> }` without creating a new link.
- Otherwise a first question is generated (Gemini when enabled, otherwise the injected
  `startInterviewWithAI`), prior open sessions are closed/revoked, a random interview token is
  generated, the session is created with status `pending`, `maxTurns: 25`, `expiresAt =
  now + expiresInDays (default 14) days`, and the response is `201 { "interviewUrl": "/interview/<token>", "session": ... }`.

Errors: `400 INVALID_BRIEF_ID` / `400 INVALID_INTERVIEW_INPUT`, `401`, `404 BRIEF_NOT_FOUND`.

## 9. `GET /api/briefs/:id/interview`

Workspace token required.

Response `200`: `{ "session": <latest session> }`. Errors: `400 INVALID_BRIEF_ID`, `401`, `404
INTERVIEW_NOT_FOUND` (no session exists for the brief).

## 10. `PATCH /api/briefs/:id/interview`

Workspace token required. Body (strict, Zod `interviewSuggestionActionSchema`): `{ "rejectedKey": "string" }`.

Only keys that correspond to a genuine pending suggestion in the latest interview report are accepted:
`suggestion-title`, `suggestion-summary`, `deliv-<id>` for pending suggestion deliverables, and
`rec-<id>` for pending AI recommendations. The key is added to the report's
`rejectedSuggestionKeys`.

Errors: `400 INVALID_SUGGESTION_ACTION`, `400 INVALID_SUGGESTION_KEY`, `401`, `404 INTERVIEW_NOT_FOUND`,
`409 INTERVIEW_VERSION_CONFLICT`.

Response `200`: `{ "session": <updated session> }`.

## 11. `GET /api/interview/:token` (public)

No workspace token. `:token` must be a valid interview token (URL-safe base64). The response is the
public interview view (`formatPublicInterviewView`):

```json
{
  "status": "in_progress",
  "projectTitle": "...",
  "currentQuestion": { "...": "question, plainExplanation, priority, targetSummary" } | null,
  "conversationHistory": [ { "id": "...", "question": "...", "answer": "..." } ],
  "turnNumber": 1,
  "turnsCompleted": 0,
  "maxTurns": 25,
  "version": 1,
  "expiresAt": "ISO-8601",
  "completedAt": null,
  "clientSummary": { "confirmedPoints": [ "..." ] }   // present once the session finished
}
```

Availability rules: unknown token -> `404 INTERVIEW_NOT_FOUND`; closed session -> `410 INTERVIEW_REVOKED`;
expired -> `410 INTERVIEW_EXPIRED`; finished sessions are still readable here (`allowFinished: true`).

Errors: `400 INVALID_INTERVIEW_TOKEN`.

## 12. `POST /api/interview/:token/answer` (public)

No workspace token. Rate limit 20/minute. Body (strict, Zod `interviewAnswerInputSchema`):
`{ "expectedVersion": 1, "answer": "string (1–1500 chars)", "idempotencyKey": "optional string (≤128)" }`.
Idempotency: the same key replays the stored response (`session.lastSubmission.response`) without
re-processing. The answer is validated, the turn is evaluated (answer assessment, extracted facts with
evidence, gap evaluations, next question or completion decision), and the session state advances.
`expectedVersion` must match the current session version.

Errors: `400 INVALID_INTERVIEW_TOKEN` / `400 INVALID_ANSWER_INPUT`, `401` (none), `404 INTERVIEW_NOT_FOUND`,
`409 INTERVIEW_VERSION_CONFLICT`, `409 INTERVIEW_ALREADY_FINISHED` (session already finished), `410
INTERVIEW_REVOKED` / `410 INTERVIEW_EXPIRED`.

Response `200`: the updated public interview view (same shape as `GET /api/interview/:token`).

## 13. Common Error Codes

| Code | HTTP | Meaning |
| --- | --- | --- |
| `INVALID_INPUT` | 400 | Analyze request failed Zod validation. |
| `INVALID_BRIEF_ID` | 400 | Path param is not a UUID. |
| `INVALID_PATCH_BODY` | 400 | Patch failed schema/invariant validation. |
| `INVALID_CLARIFICATIONS_INPUT` | 400 | Clarifications input invalid. |
| `INVALID_INTERVIEW_INPUT` | 400 | Interview creation params invalid. |
| `INVALID_SUGGESTION_ACTION` | 400 | Suggestion rejection payload invalid. |
| `INVALID_SUGGESTION_KEY` | 400 | Rejected key does not match a pending suggestion. |
| `INVALID_ANSWER_INPUT` | 400 | Answer input invalid. |
| `INVALID_INTERVIEW_TOKEN` | 400 | Interview token malformed. |
| `AUTH_REQUIRED` | 401 | Missing `Authorization: Bearer` token. |
| `INVALID_SESSION` | 401 | Access token invalid, expired, or revoked. |
| `INVALID_CREDENTIALS` | 401 | Wrong email or password. |
| `EMAIL_TAKEN` | 409 | Signup email already has an account. |
| `EMAIL_NOT_CONFIRMED` | 401 | Sign-in attempted before email confirmation. |
| `AUTH_NOT_CONFIGURED` | 503 | Supabase Auth credentials missing on the backend. |
| `AUTH_RATE_LIMITED` | 429 | Too many auth attempts. |
| `BRIEF_NOT_FOUND` | 404 | Brief does not exist (or not in the caller's workspace). |
| `INTERVIEW_NOT_FOUND` | 404 | Interview/session not found, or no session for a brief. |
| `BRIEF_VERSION_CONFLICT` | 409 | Optimistic concurrency version mismatch (brief or interview session). |
| `INTERVIEW_VERSION_CONFLICT` | 409 | Version mismatch on interview answer or report update. |
| `INTERVIEW_ALREADY_FINISHED` | 409 | The interview session has already concluded. |
| `INTERVIEW_REVOKED` | 410 | Link revoked (session closed). |
| `INTERVIEW_EXPIRED` | 410 | Link expired. |
| `RATE_LIMIT_EXCEEDED` | 429 | Rate limit exceeded for the route. |
| `PAYLOAD_TOO_LARGE` | 413 | JSON body > 32kb. |
| `MALFORMED_JSON` | 400 | Body is not valid JSON. |
| `DB_NOT_CONFIGURED` | 503 | Database not configured. |
| `DB_READ_FAILED` / `DB_WRITE_FAILED` | 503 | Database access error. |
| `AI_NOT_CONFIGURED` | 503 | No AI provider available for the required operation. |
| `AI_TIMEOUT` | 504 | AI provider timed out. |
| `AI_UPSTREAM_ERROR` | 502 | AI provider returned an upstream error. |
| `AI_EMPTY_RESPONSE` | 502 | AI provider returned an empty/invalid response. |
| `AI_INCOMPLETE_SCHEMA` | 500 (validation gate) | AI returned an incomplete response for a turn (retried once). |
| `AI_MALFORMED_JSON` | 500 (validation gate) | AI returned malformed JSON (validation gate). |
| `KNOWLEDGE_LIBRARY_INCOMPLETE` | 503 | Knowledge library has fewer than the required 90 active lessons. |

Additional validation gate codes (raised by validators as `ValidationGateError`): `AI_INVALID_REFERENCE`,
`AI_INCOMPLETE_SCHEMA`, `AI_MALFORMED_JSON`, `AI_DUPLICATE_CONTENT`, `AI_UNGROUNDED_SUMMARY`,
`AI_UNGROUNDED_DELIVERABLE`, `AI_UNSUPPORTED_QUOTE`, `AI_DUPLICATE_DELIVERABLE`, `DUPLICATE_QUESTION_SUBMISSION`,
`INVALID_QUESTION_ID`, `QUESTION_ALREADY_ANSWERED`, `INVALID_DELIVERABLE_SOURCE`, `INVALID_INPUT`.

**Note:** for server errors (statusCode >= 500), the centralized error handler logs details server-side
and, in production, returns only the generic message.

## 4. Authentication Details

- Access token: sent via `Authorization: Bearer <token>`. `createRequireAuth` verifies it with Supabase
  Auth (`auth.getUser`) and attaches `req.user` / `req.ownerId`. All brief queries are scoped by that
  verified id.
- Session lifetime: access tokens are short-lived; the frontend refreshes them with the refresh token
  shortly before expiry, and drops the session if the refresh fails.
- Interview token: 256-bit random URL-safe token; only the SHA-256 hash is stored. The token appears in
  the `interviewUrl` (`/interview/<token>`) exactly once, at creation.
- Database isolation: `briefs.owner_user_id` plus RLS policies (`briefs_owner_*`,
  `interview_sessions_owner_*`) enforce the same rule in Postgres. The backend uses the service role
  (which bypasses RLS) and therefore always filters by the verified owner id as well.

## 5. Idempotency

- `POST /api/interview/:token/answer` accepts an idempotency key via the `Idempotency-Key` header or
  the `idempotencyKey` body field. Replaying the same key returns the stored response without
  reprocessing the answer.
- `POST /api/briefs/:id/clarifications` does not use idempotency keys; optimistic concurrency
  (`expectedVersion`) is used instead.
