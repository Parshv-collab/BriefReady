# Testing

This document describes how the delivered application is tested. Tests are executed with Node's built-in
test runner (`node --test`), so no extra test framework is required.

## 1. Commands

Backend:

```bash
cd backend && npm test
```

Frontend:

```bash
cd frontend && npm test
```

Frontend production build (also a build smoke check):

```bash
cd frontend && npm run build
```

Test discovery is file-glob based (`tests/*.test.js` in each package), so every `*.test.js` file in the
tests directory is executed.

## 2. Test Inventory and Coverage

Backend (36 test files, 178 tests, all passing):

| File | Coverage |
| --- | --- |
| `api.test.js` | Session auth (missing/malformed/unverifiable bearer token), request validation, analysis endpoint contract, payload size, malformed JSON, error handler. |
| `authIsolation.test.js` | Signup/login/refresh/logout, duplicate and weak-credential errors, invalid/expired/revoked sessions, unauthenticated access to every protected route, two-account separation for briefs/dashboard/interviews, cross-account update/delete attempts, client-supplied ownership ids ignored, client interview access without an account, and fail-closed behaviour without an auth service. |
| `clarifications.test.js` | Clarification answer validation (unknown/already-answered question ids), merge validation, version conflicts, answer processing and follow-up generation. |
| `dashboard.test.js` | `computeDashboardMetrics`: overview counters, conversion funnel, rejection breakdown, pipeline status derivation. |
| `deliverableProvenanceAcrossSessions.test.js` | Deliverable source validation against confirmed facts from all interview sessions of a brief (D-08). |
| `fix1FirstQuestionProvider.test.js` | First question provider selection (Gemini vs injected NVIDIA NIM function). |
| `fix2GapResolutionIds.test.js` | Deterministic gap ids and gap resolution id handling. |
| `flexibleEnvelope.test.js` | Versioned AI envelope unwrapping and prototype-pollution key blocking. |
| `fullLibraryInteractions.test.js` | Gemini interactions with the full knowledge library (all 90 lessons). |
| `gapConfirmedTopicFallback.test.js`, `gapDecisionScope.test.js`, `gapEvidenceRelevance.test.js`, `gapMateriality.test.js`, `gapReconciliationMetadata.test.js`, `gapResolutionSemantic.test.js`, `gapStatusMonotonicity.test.js`, `gapTargetResolution.test.js` | Gap registry: deterministic targets (missing/unclear/context fields), gap materiality, evidence relevance, status monotonicity, semantic gap resolution, decision scope, reconciliation metadata. |
| `geminiInteractions.test.js` | Gemini interaction construction: prompts, handover separation (originalClientRequest, gapRegistry, confirmedRequirements, proposedUnapprovedSuggestions, unresolvedQuestionsAndMissingInfo, intakeConstraints, sharedReasoningLessons), recovery, heavy library stripping. |
| `interview.test.js` | Interview router: create/reuse/regenerate semantics, public view formatting, answer submission, version conflicts, idempotency, revoked/expired/finished session rules. |
| `interviewCompletionGuard.test.js` | Completion rules: max turns, AI decision `complete`, unresolved items routing to `needs_freelancer_review`, duplicate-question completion. |
| `interviewGrounding.test.js` | Interview turn evaluation grounding: extracted facts must cite evidence; answer assessment rules; contradictory/vague/incomplete handling. |
| `interviewRegenerateSemantics.test.js` | Regenerate replaces open sessions; `regenerate: false` reuses an open session and returns only `{ session }`. |
| `knowledgeLibraryMinimum.test.js` | The knowledge library must contain at least the expected 90 active lessons; fewer fails closed. |
| `knowledgeRetrieval.test.js` | Knowledge library loading, control flag handling, domain filtering vs full library. |
| `patchOutcomeConsistency.test.js` | PATCH invariants: rejection reason required for `rejected`; reason only allowed with `rejected`; outcome transitions clearing rejection fields. |
| `providerParity.test.js` | Gemini and NVIDIA NIM paths produce equivalent structured results for the same inputs. |
| `publicInterviewView.test.js` | Public interview view shape (status, projectTitle, currentQuestion, conversationHistory, turnNumber, turnsCompleted, maxTurns, version, expiresAt, completedAt, clientSummary). |
| `recommendationApproval.test.js` | Pending recommendation handling: approval sources `ai_recommendation`, dismissal keys (`rec-<id>`). |
| `recoveryGapRegistry.test.js` | Gap registry rebuilt from handover context and persisted turns after interaction recovery. |
| `rejectedSuggestionKeyValidation.test.js` | Only genuine pending suggestion keys are accepted; others rejected with `INVALID_SUGGESTION_KEY`. |
| `reliability.test.js` | Retry path for incomplete AI turn responses (single retry), error propagation. |
| `reportQuality.test.js` | Report assembly quality: unresolved items, aiRecommendations, suggestedTitle/summary/deliverables caps. |
| `task4HandoverFixes.test.js` | Handover fixes from the task-4 audit (separation of original request, gap registry, confirmed requirements, unapproved suggestions, unresolved items). |
| `trainingPipeline.test.js` | Training pipeline scripts (distiller, evaluator, independent validator) run on synthetic data. |
| `validation.test.js` | Analysis/clarification validation gates: evidence grounding, duplicates, ambiguity requirements, deliverable source validation, clarification answer validation. |
| `vagueTerms.test.js` | Configurable vague-term rules: positive terms (modern/simple/ASAP), domain-phrase negatives ("simple interest"), concrete-date context, one detection per term, no duplication of an existing finding, verbatim evidence and question targets, and no invented deliverables. |

Frontend (6 test files, 31 tests, all passing):

| File | Coverage |
| --- | --- |
| `auth.test.js` | Frontend auth flow: signup persists a session, duplicate/weak signup rejected, login success and failure, logout clears and revokes, invalid and expired sessions are cleared, refresh rotates an expired token. |
| `focusTrap.test.js` | Dialog focus management: initial focus, Tab wrapping within the dialog, Escape to close, focus restoration, scroll lock. |
| `dialogFocusScope.test.js` | Nested dialogs: topmost-only Escape/Tab routing, background dialogs ignore keys, focus restoration only from the topmost dialog, and reference-counted scroll locking. |
| `integration.test.js` | End-to-end API integration with an in-memory server: signup, full lifecycle (analyze -> brief -> interview link -> client answer -> report), multi-round clarifications, manual edits, version conflicts, account isolation, session-expiry handling, friendly server/network errors. |
| `interviewIntegration.test.js` | Interview lifecycle integration: create session, public view, answer submission, report generation, clarification flow from interview context. |
| `uxRegression.test.js` | UX regression checks for workspace views, navigation, dialog behaviour, the clarification queue, the dashboard attention list, and known limitations. |

## 3. How Tests Work

- Tests use Node's built-in `node:test` runner with `node:assert`.
- Backend tests inject in-memory repositories, a deterministic fake auth service
  (`backend/tests/helpers/testAuth.js`), and AI functions into `createApp` (dependency injection in
  `backend/src/app.js`). Tokens of the form `test-<userId>` verify as that identity; `test-expired-<id>`
  always fails. No live Supabase connection and no live AI calls are required.
- Frontend tests use `node:test` against the React components' logic and API integration via a local
  test server that runs the real backend app with the fake auth service, so signup/login/logout and
  session persistence are exercised end to end over HTTP.
- These tests prove the HTTP authorization layer and the owner-scoped query contract. They do NOT
  execute the SQL RLS policies; the database-level verification plan is in
  [`SETUP_AND_DEPLOYMENT.md`](SETUP_AND_DEPLOYMENT.md).

## 4. Verified Numbers

- Backend: 36 test files, 178 tests, 0 failures.
- Frontend: 6 test files, 31 tests, 0 failures.
- Frontend production build (Vite): 47 modules transformed; output `dist/index.html`,
  `dist/assets/index-*.css` (42.21 kB / 7.56 kB gzip) and `dist/assets/index-*.js` (346.32 kB /
  98.87 kB gzip).

## 5. Evaluation Evidence (from earlier artifacts, not part of the test suite)

The earlier evaluation checkpoints (scenario-scoped runs) show:

- Scenarios: `scn_straightforward` (bakery marketing website) and `scn_compliance_healthcare`.
- Test A baseline runs injected `lessonsInjectedCount: 0`; Test B full-library runs injected
  `lessonsInjectedCount: 90`.

## 6. What Is Not Verified Here

- Live Supabase database and its RLS policies (migrations are not executed in tests; the repository is
  faked). See the two-account PostgREST verification plan in `SETUP_AND_DEPLOYMENT.md`.
- Live custom auth provider (signup/login are tested against an injected auth service, not a live
  database-backed auth implementation).
- Live Gemini or NVIDIA NIM provider calls.
- Browser-based end-to-end tests (no Playwright/Cypress in this repository).
- Manual browser verification is separate from the suite: the primary screens were rendered and
  inspected at 1440×900, 834×1112 and 390×844 against a seeded local backend. That check covered
  sign-in, sign-up, dashboard, intake, report, clarifications, interview management, evidence, editable
  brief, history and the public client interview; no page errors or horizontal overflow were observed at
  mobile width, apart from one expected 404 when a brief without an interview session is opened. The 20
  screenshots are in [`submission/screenshots/`](submission/screenshots). This was a manual visual check,
  not an automated visual-regression suite.

Residual UI limits (rule-based vague-term interpretation, append-only clarification answers, no automated
visual regression) are documented in [USER_GUIDE](USER_GUIDE.md) and
[ROUND_1_COMPLIANCE](ROUND_1_COMPLIANCE.md).
