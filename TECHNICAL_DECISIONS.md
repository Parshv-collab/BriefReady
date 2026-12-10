# Technical Decisions

This document records the design decisions behind the delivered BriefReady application, the remediation
of the earlier adversarial audit findings, and the known limitations. Every decision is tied to source
locations and test evidence where available.

Status vocabulary used throughout:

- `IMPLEMENTED AND VERIFIED` — implemented and covered by tests.
- `IMPLEMENTED NOT FULLY VERIFIED` — implemented, but not exercised end-to-end in tests.
- `PARTIALLY IMPLEMENTED` — implemented for a subset of the original requirement.
- `NOT IMPLEMENTED` — required by the original requirement but not present in the code.
- `UNVERIFIED` — not confirmed by code or tests.

## 1. Confirmed Design Decisions

| # | Decision | Status | Source evidence |
| --- | --- | --- | --- |
| D1 | Strict no-fabrication validation: every confirmed/unclear item must cite evidence (exact `sourceQuote` substring or a `sourceClauseIndex`), unclear items must include an ambiguity, missing items must include a topic and reason. | IMPLEMENTED AND VERIFIED | `backend/src/schemas/briefSchemas.js` (`aiAnalysisOutputSchema` refinements), `backend/src/validators/analysisValidator.js`, tests in `backend/tests/validation.test.js`, `backend/tests/interviewGrounding.test.js`, `backend/tests/gapEvidenceRelevance.test.js` |
| D2 | Clarification questions are prioritised (high/medium/low) and target unclear findings, missing findings, or intake-context fields (`target.kind = unclear|missing|context`). | IMPLEMENTED AND VERIFIED | `backend/src/schemas/briefSchemas.js` (`clarificationQuestions[].target`), `backend/src/validators/analysisValidator.js`, `backend/tests/fix2GapResolutionIds.test.js` |
| D3 | Gap registry uses deterministic gap ids (stable ids for missing/unclear/context targets) and gap resolution is tracked per gap with evidence scoping (`evidenceClauseIndices`, `evidenceQuote`, `supportingFactIndices`) and status monotonicity (resolved -> declined -> deferred -> unresolved transitions are monotonic). | IMPLEMENTED AND VERIFIED | `backend/src/validators/interviewValidator.js` (gap registry and `reconcileDeveloperGaps`), `backend/src/schemas/interviewSchemas.js` (`gapEvaluationSchema`), tests: `gapTargetResolution`, `gapStatusMonotonicity`, `gapDecisionScope`, `gapEvidenceRelevance`, `gapResolutionSemantic`, `gapReconciliationMetadata`, `fix2GapResolutionIds`, `recoveryGapRegistry` |
| D4 | Provider parity: the same structured result is produced by the Gemini path and the NVIDIA NIM path (chat completions with JSON mode). | IMPLEMENTED AND VERIFIED | `backend/src/services/geminiInteractions.js`, `backend/src/services/nvidiaNim.js`, `backend/tests/providerParity.test.js` |
| D5 | Knowledge library minimum of 90 active lessons; loading fewer fails closed (`KNOWLEDGE_LIBRARY_INCOMPLETE`); the library is injectable and can be disabled via the `knowledge_retrieval_enabled` control flag; the library is used as transferable reasoning guidance only, never as mandatory rules. | IMPLEMENTED AND VERIFIED | `backend/src/training/knowledgeRetriever.js` (`EXPECTED_ACTIVE_LESSONS = 90`), `backend/tests/knowledgeLibraryMinimum.test.js`, `backend/tests/fullLibraryInteractions.test.js`, `backend/tests/knowledgeRetrieval.test.js` |
| D6 | Optimistic concurrency via version columns on `briefs` and `interview_sessions`; stale versions produce `409 BRIEF_VERSION_CONFLICT` / `409 INTERVIEW_VERSION_CONFLICT`. | IMPLEMENTED AND VERIFIED | `backend/supabase/migrations/002_add_version_column.sql`, `backend/supabase/migrations/003_add_interview_sessions.sql`, `backend/src/db/supabase.js`, `backend/tests/validation.test.js`, `backend/tests/interview.test.js`, `backend/tests/patchOutcomeConsistency.test.js` |
| D7 | Idempotent client interview answers: idempotency key via the `Idempotency-Key` header or `idempotencyKey` body; replays return the stored response; version mismatch is rejected. | IMPLEMENTED AND VERIFIED | `backend/src/routes/interview.js` (answer route), `backend/src/schemas/interviewSchemas.js`, tests in `backend/tests/interview.test.js`, `backend/tests/publicInterviewView.test.js` |
| D8 | AI envelope version 2 with prototype-pollution key blocking and bounded extension keys; legacy flat envelopes are still unwrapped. | IMPLEMENTED AND VERIFIED | `backend/src/schemas/aiEnvelope.js`, `backend/tests/flexibleEnvelope.test.js` |
| D9 | Deliverable provenance: each deliverable's `sourceId` must reference a real confirmed fact, clarified fact, or persisted AI recommendation; AI-recommendation approval sources as `ai_recommendation`, never as a client fact (D-08). | IMPLEMENTED AND VERIFIED | `backend/src/validators/analysisValidator.js` (`validateDeliverableSources`), `backend/src/schemas/briefSchemas.js` (`deliverableUpdateSchema`), `backend/tests/deliverableProvenanceAcrossSessions.test.js`, `backend/tests/recommendationApproval.test.js` |
| D10 | Outcome invariants: `outcomeStatus: "rejected"` requires a rejection reason from the fixed enum; rejection fields are only allowed with `rejected`; conversion or null clears rejection fields. | IMPLEMENTED AND VERIFIED | `backend/src/schemas/briefSchemas.js` (`patchBriefSchema` refines), `backend/src/routes/briefs.js`, `backend/tests/patchOutcomeConsistency.test.js` |
| D11 | Suggestion rejection is restricted to genuine pending suggestion keys: `suggestion-title`, `suggestion-summary`, `deliv-<id>`, `rec-<id>`. | IMPLEMENTED AND VERIFIED | `backend/src/routes/interview.js`, `backend/tests/rejectedSuggestionKeyValidation.test.js` |
| D12 | The developer-to-client handover explicitly separates original request, gap registry, latest approved brief, confirmed requirements, unapproved suggestions, unresolved questions/missing info, intake constraints, developer conversation context, and shared reasoning lessons; heavy library content is stripped from stored handover context. | IMPLEMENTED AND VERIFIED | `backend/src/services/geminiInteractions.js` (`buildDeveloperToClientHandover`, `stripHeavyLibraryForStorage`), `backend/src/services/nvidiaNim.js`, tests: `geminiInteractions`, `task4HandoverFixes`, `fullLibraryInteractions`, `recoveryGapRegistry` |
| D13 | Session status transitions: `pending` -> `in_progress` once a turn exists; `completed` only when the interview ends with no unresolved items and no vague/contradictory ending; otherwise `needs_freelancer_review`; `closed` on regenerate/revocation. | IMPLEMENTED AND VERIFIED | `backend/src/validators/interviewValidator.js`, `backend/tests/interviewCompletionGuard.test.js`, `backend/tests/interviewRegenerateSemantics.test.js` |
| D14 | Vague target audience detection (e.g., an audience too broad to act on) routes ambiguous context to clarification and can force `needs_freelancer_review` when the interview cannot resolve it. | IMPLEMENTED AND VERIFIED | `backend/src/validators/interviewValidator.js` (`isVagueOrContradictory`), tests in `backend/tests/gapTargetResolution.test.js`, `backend/tests/interview.test.js` |
| D15 | Dialog focus management (initial focus, Tab wrap within the dialog, Escape to close, focus restoration, scroll lock) implemented as a shared hook used by ConfirmDialog, HistoryDrawer, Dashboard outcome dialog and AppShell mobile menu. | IMPLEMENTED AND VERIFIED | `frontend/src/utils/focusTrap.js`, `frontend/src/hooks/useDialogFocus.js`, `frontend/tests/focusTrap.test.js`, `frontend/tests/uxRegression.test.js` |

## 2. Remediation of the Adversarial Audit Findings

Status legend (from the earlier audit remediation record):

| ID | Area | Finding | Status | Tests |
| --- | --- | --- | --- | --- |
| H-01 | Gap evidence relevance | Evidence existed but was not semantically relevant to the gap. | FIXED AND VERIFIED | `backend/tests/gapEvidenceRelevance.test.js` (5/5) |
| H-02 | Gap resolution scope | (Fixed before this audit session; preserved; 7 regression tests still pass). | FIXED AND VERIFIED | preserved regression tests |
| H-03 | Decline/deferral semantics | Decline/deferral signals were turn-scoped; decisions must be grounded in the cited clause/evidence; "no problem" is not a decline. | FIXED AND VERIFIED | `backend/tests/gapDecisionScope.test.js` (8/8) |
| H-04 | Gap status monotonicity | Gap status transitions were non-monotonic. | FIXED AND VERIFIED | `backend/tests/gapStatusMonotonicity.test.js` (5/5) |
| M-01 | Hardcoded high-impact keyword gate | A keyword heuristic was replaced by gap materiality rules. | FIXED AND VERIFIED | `backend/tests/gapMateriality.test.js` (5/5) |
| M-02 | Structured mode dropped confirmed-topics fallback | The confirmed-topics fallback is retained in structured mode. | FIXED AND VERIFIED | `backend/tests/gapConfirmedTopicFallback.test.js` (3/3) |
| M-03 | Reconciliation dedupe lost gap metadata | Dedupe now preserves gap metadata. | FIXED AND VERIFIED | `backend/tests/gapReconciliationMetadata.test.js` (3/3) |
| M-04 | Gemini/NIM provider parity | Provider parity verified. | FIXED AND VERIFIED | `backend/tests/providerParity.test.js` (2/2) |
| L-01 | Dead `q.gapId` write | Dead write removed. | FIXED AND VERIFIED | `backend/tests/validation.test.js` (10/10) |
| L-02 | Latent gap-ID mismatch fallback | Latent mismatch handled; legacy decline without registry metadata rejected unless genuine. | FIXED AND VERIFIED | `backend/tests/gapTargetResolution.test.js` (5/5) |
| L-03 | Pre-upgrade recovery could have an empty registry | Pre-upgrade recovery rebuilds a gap registry. | FIXED AND VERIFIED | `backend/tests/recoveryGapRegistry.test.js` (2/2) |
| D-06 | Knowledge-library minimum defaulted to 1 | Minimum is now 90 and loading fewer fails closed (production DB count not locally observable). | FIXED AND VERIFIED | `backend/tests/knowledgeLibraryMinimum.test.js`, `backend/tests/geminiInteractions.test.js`, `backend/tests/fullLibraryInteractions.test.js` (6/6) |
| D-08 | Recommendation approval sent an unsupported source ID | Approval now sources `ai_recommendation` with a persisted recommendation id; re-validation depends on the latest interview report. | FIXED AND VERIFIED | `backend/tests/recommendationApproval.test.js` (4/4) |

Known residual limitations from the audit record (documented, not fully verified):

- H-01 relevance is lexical/entity-based, not true semantic inference; the gate rejects unsupported
  evidence but never confirms it.
- Registry can exceed the schema cap for unusually large finding sets; unevaluated gaps remain open
  and escalate to review.
- D-06 cannot be confirmed against production rows locally.

## 2b. Phase 3 Handover Audit Remediation (folded in)

The Phase 3 developer-to-client handover audit (inspection-only) identified these findings; the current
implementation addresses them as follows:

- First-question provider mismatch: `POST /api/briefs/:id/interview` now uses the same first-question
  provider path as later turns (Gemini when enabled, otherwise the injected NVIDIA NIM function) and
  passes the same context (original request, intake context, findings, clarification questions) as the
  handover. Covered by `backend/tests/fix1FirstQuestionProvider.test.js`.
- Handover completeness: `buildDeveloperToClientHandover` now forwards all clarification questions
  (`clarificationQuestions` sorted by priority; `highPriorityClarificationQuestions` for high-priority
  questions) in addition to `unresolvedQuestionsAndMissingInfo`, so medium/context-targeted questions are
  no longer dropped from the handover. Covered by `backend/tests/gapConfirmedTopicFallback.test.js`,
  `backend/tests/task4HandoverFixes.test.js`, `backend/tests/fullLibraryInteractions.test.js`.
- Completion guard: `reconcileDeveloperGaps` prevents a false `completed` status when unresolved gaps
  remain; standalone `findings.unclear` items are reconciled. Covered by
  `backend/tests/gapReconciliationMetadata.test.js`, `backend/tests/recoveryGapRegistry.test.js`,
  `backend/tests/interviewCompletionGuard.test.js`.
- Turn prompt alignment: the interview turn prompt instructs the model to check missing/unclear items and
  open clarification questions before asking the wrap-up question or setting `decision: "complete"`.
  Residual risk (documented in the audit): the guard routes to `needs_freelancer_review` but may not
  force the client to answer the missed question on the next turn.

## 3. Documented Limitations (current)

| Requirement / behaviour | Status | Notes |
| --- | --- | --- |
| Vague-term keyword detection for words like "modern", "simple", "ASAP". | IMPLEMENTED (heuristic rules) | `backend/src/validators/vagueTermRules.js` flags explicit terms with verbatim evidence and a follow-up question. It ignores domain phrases and cannot infer intent; see D14. |
| Clarification-question answer UI rendered in workspace views. | IMPLEMENTED | `frontend/src/components/ClarificationsPanel.jsx` is mounted as the workspace **Clarifications** tab and persists answers through the existing endpoint. Answers are append-only. |
| Nested/overlapping dialog focus trapping (shared focus scope). | IMPLEMENTED | `frontend/src/utils/dialogFocusScope.js` keeps one stack; only the topmost dialog handles Escape/Tab and restores focus. |
| Full page-by-page responsive and interactive verification of every view. | PARTIALLY VERIFIED | Primary screens were rendered and inspected in Chrome at 1440×900, 834×1112 and 390×844 against a seeded local backend (see `submission/screenshots/`). Not an automated visual-regression suite; unusual viewports were not audited. |
| Moving session tokens from localStorage to an httpOnly cookie. | NOT IMPLEMENTED | Auth access tokens are stored in `localStorage` (`briefready_session`) and sent as `Authorization: Bearer`. |
| Production deployment configuration in the repository. | NOT IMPLEMENTED | No deployment config files committed; see [Setup and Deployment](SETUP_AND_DEPLOYMENT.md). |
| Separate freelancer account / client record entity in the database. | IMPLEMENTED (freelancer accounts) | Freelancer accounts are stored in the `users` table (argon2id password hashes); clients have no account and use the interview token. See [Data Model](DATA_MODEL.md). |

## 4. Where to Look Next

- Architecture: [Architecture](ARCHITECTURE.md)
- Schema: [Data Model](DATA_MODEL.md)
- API: [API Reference](API_REFERENCE.md)
- Tests: [Testing](TESTING.md)
- User workflow: [User Guide](USER_GUIDE.md)
