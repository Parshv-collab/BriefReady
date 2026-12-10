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

Backend (34 test files, 161 tests, all passing):

| File | Coverage |
| --- | --- |
| `api.test.js` | Workspace auth (missing/invalid token), request validation, analysis endpoint contract, payload size, malformed JSON, error handler. |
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

Frontend (4 test files, 20 tests, all passing):

| File | Coverage |
| --- | --- |
| `focusTrap.test.js` | Dialog focus management: initial focus, Tab wrapping within the dialog, Escape to close, focus restoration, scroll lock. |
| `integration.test.js` | End-to-end API integration with an in-memory server: full lifecycle (analyze -> brief -> interview link -> client answer -> report), multi-round clarifications, manual edits, version conflicts, workspace isolation. |
| `interviewIntegration.test.js` | Interview lifecycle integration: create session, public view, answer submission, report generation, clarification flow from interview context. |
| `uxRegression.test.js` | UX regression checks for workspace views, navigation, dialog behaviour, and known limitations. |

## 3. How Tests Work

- Tests use Node's built-in `node:test` runner with `node:assert`.
- Backend tests inject in-memory repositories and AI functions into `createApp` (dependency injection in
  `backend/src/app.js`). No live Supabase connection and no live AI calls are required.
- Frontend tests use `node:test` against the React components' logic and API integration via a local
  test server that mimics the backend routes.

## 4. Verified Numbers

- Backend: 34 test files, 161 tests, 0 failures.
- Frontend: 4 test files, 20 tests, 0 failures.
- Frontend production build (Vite): 43 modules transformed; output `dist/index.html`,
  `dist/assets/index-*.css` (61.15 kB / 9.63 kB gzip) and `dist/assets/index-*.js` (328.24 kB /
  93.96 kB gzip).

## 5. Evaluation Evidence (from earlier artifacts, not part of the test suite)

The earlier evaluation checkpoints (scenario-scoped runs) show:

- Scenarios: `scn_straightforward` (bakery marketing website) and `scn_compliance_healthcare`.
- Test A baseline runs injected `lessonsInjectedCount: 0`; Test B full-library runs injected
  `lessonsInjectedCount: 90`.

## 6. What Is Not Verified Here

- Live Supabase database (migrations are not executed in tests; the repository is faked).
- Live Gemini or NVIDIA NIM provider calls.
- Browser-based end-to-end tests (no Playwright/Cypress in this repository).
- Full page-by-page responsive and interactive visual verification of every view; this requires a
  running backend with data and was not performed.

Known UI limitations (nested/overlapping dialogs, unwired ClarificationsPanel, missing vague-term
keyword detection) are documented in [USER_GUIDE](USER_GUIDE.md) and
[ROUND_1_COMPLIANCE](ROUND_1_COMPLIANCE.md).
