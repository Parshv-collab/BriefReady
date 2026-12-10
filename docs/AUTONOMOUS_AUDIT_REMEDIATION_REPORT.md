# BriefReady — Autonomous Audit Remediation Report

Date: 2026-12-09
Branch: `feat/ai-intelligence-phase1`
Scope: remaining H/M/L findings from the adversarial audit plus deferred D-06 and D-08.
Constraint compliance: no live Gemini/NIM calls, no production Supabase access, no migrations, no deploy, no commit/push, no `.env`/secret changes, no knowledge-library content changes, no removal of the NIM fallback.

---

## 1. Executive summary

| Finding | Severity | Status |
| --- | --- | --- |
| H-03 — decline/deferral signals were turn-scoped | High | FIXED AND VERIFIED |
| H-01 — evidence was verbatim but not gap-relevant | High | FIXED AND VERIFIED |
| H-04 — gap status was non-monotonic | High | FIXED AND VERIFIED |
| M-04 — Gemini/NIM provider parity | Medium | FIXED AND VERIFIED |
| M-01 — hardcoded high-impact keyword gate | Medium | FIXED AND VERIFIED |
| M-02 — structured mode dropped confirmed-topics fallback | Medium | FIXED AND VERIFIED |
| M-03 — reconciliation dedupe lost gap metadata | Medium | FIXED AND VERIFIED |
| L-01 — dead `q.gapId` write | Low | FIXED AND VERIFIED |
| L-02 — latent gap-ID mismatch fallback | Low | FIXED AND VERIFIED |
| L-03 — pre-upgrade recovery could have an empty registry | Low | FIXED AND VERIFIED |
| D-06 — knowledge-library minimum defaulted to 1 | Deferred | FIXED AND VERIFIED (production DB count not locally observable) |
| D-08 — recommendation approval sent an unsupported source ID | Deferred | FIXED AND VERIFIED |

H-02 was already fixed before this session and was preserved; its 7 regression tests still pass.

Final verification:

- Backend: `cd backend && npm test` → **139 tests, 139 pass, 0 fail**
- Frontend: `cd frontend && npm test` → **4 tests, 4 pass, 0 fail**
- Frontend production build: `cd frontend && npm run build` → **success** (`dist/assets/index-Fn-5luEl.js`, 315.70 kB)

---

## 2. Git state

### Initial state (start of this session)

```
On branch feat/ai-intelligence-phase1
Changes not staged for commit:
  modified: backend/src/routes/interview.js
  modified: backend/src/schemas/interviewSchemas.js
  modified: backend/src/services/geminiInteractions.js
  modified: backend/src/services/nvidiaNim.js
  modified: backend/src/validators/analysisValidator.js
  modified: backend/src/validators/interviewValidator.js
Untracked files:
  backend/tests/gapResolutionSemantic.test.js
```

### Final state

```
 M backend/src/routes/briefs.js
 M backend/src/routes/interview.js
 M backend/src/schemas/briefSchemas.js
 M backend/src/schemas/interviewSchemas.js
 M backend/src/services/geminiInteractions.js
 M backend/src/services/nvidiaNim.js
 M backend/src/training/knowledgeRetriever.js
 M backend/src/validators/analysisValidator.js
 M backend/src/validators/interviewValidator.js
 M backend/tests/fix2GapResolutionIds.test.js
 M backend/tests/geminiInteractions.test.js
 M backend/tests/interview.test.js
 M backend/tests/validation.test.js
 M frontend/src/components/EditableBriefPanel.jsx
 M frontend/src/components/FinalRequirementsReport.jsx
?? backend/tests/gapConfirmedTopicFallback.test.js
?? backend/tests/gapDecisionScope.test.js
?? backend/tests/gapEvidenceRelevance.test.js
?? backend/tests/gapMateriality.test.js
?? backend/tests/gapReconciliationMetadata.test.js
?? backend/tests/gapResolutionSemantic.test.js
?? backend/tests/gapStatusMonotonicity.test.js
?? backend/tests/gapTargetResolution.test.js
?? backend/tests/knowledgeLibraryMinimum.test.js
?? backend/tests/providerParity.test.js
?? backend/tests/recommendationApproval.test.js
?? backend/tests/recoveryGapRegistry.test.js
```

No files were deleted, staged, committed or pushed. `docs/AUTONOMOUS_AUDIT_REMEDIATION_REPORT.md` and `docs/AUTONOMOUS_AUDIT_REMEDIATION_SUMMARY.json` are the only added documentation files.

---

## 3. Findings

### H-03 — Decline/deferral signals were turn-scoped (High)

**Root cause.** `validateGapClassifications` computed one `detectDecisionSignal(answer)` for the entire turn and applied it to every gap. A `declined` classification needed no evidence at all; a refusal phrase anywhere in a long answer could decline an unrelated gap. The legacy path (`collectLegacyGapOutcomes`) accepted any `declinedGapIds` entry on a non-empty, non-contradictory turn, and `isExplicitlyDeclinedInTurns` associated the refusal with the AI *question* + answer, so a question mentioning payments could turn an answer about email into a payment decline.

**Files changed.**
- `backend/src/validators/interviewValidator.js`
  - `detectDecisionSignal`: neutralises idioms (`no problem`, `no worries`, `no rush`, …) before pattern matching; adds `have not decided`, `haven't decided`, `not decided`, `undecided`, `still deciding`, `still to decide` as deferral cues.
  - New `resolveGapEvidence` — builds the decision text only from the quote/clauses cited for that specific gap.
  - `validateGapClassifications` decline/deferred branch: requires cited evidence (quote or valid clause index), derives the signal from that evidence only, requires clear/incomplete assessment, and fails closed to `unresolved`.
  - `collectLegacyGapOutcomes(turns, gapRegistry)`: declines require explicit refusal language, non-vague assessment, backend metadata for the gap id, and topical association with the answer. Unknown/unregistered gap ids never authorise a decline.
  - `isExplicitlyDeclinedInTurns`: association now uses the client answer, not the AI question.
- `backend/src/services/nvidiaNim.js`: `INTERVIEW_TURN_PROMPT` already requires meaning-based decisions; unchanged for H-03.

**Regression tests.** `backend/tests/gapDecisionScope.test.js` (8 tests):
H-03.1 no evidence → unresolved; H-03.2 refusal outside the cited clause cannot decline a gap; H-03.3 deferral must be in the cited clause; H-03.4 “no problem” is not a decline; H-03.5 “haven't decided” is a deferral; H-03.6 unrelated legacy decline cannot close a legacy gap; H-03.7 legacy decline without registry metadata is rejected (direct function test); H-03.8 a genuine legacy decline still closes its gap.

**Before/after.** Before: one turn-level signal could decline any gap and a wrongly declined single-gap session ended `completed` with empty `stillUnresolved`. After: unrelated/uncited declines become `unresolved`, the interview ends `needs_freelancer_review`, and the gap stays visible.

**Fixture change.** `backend/tests/fix2GapResolutionIds.test.js` previously declined a HIPAA gap with an answer that never mentioned HIPAA. That is exactly the unsafe case being fixed, so the answer now explicitly addresses the HIPAA agreement. Test intent (decline creates no confirmed requirement) is unchanged.

**Commands.** Focused: `node --test tests/gapDecisionScope.test.js` → 8/8. Full backend after H-03 → 100/100.

**Limitations.** Legacy sessions have no per-gap evidence, so association is lexical; a paraphrase that shares no topic token with the gap now fails closed into freelancer review rather than being auto-declined.

**Status: FIXED AND VERIFIED.**

---

### H-01 — Evidence existed but was not semantically relevant (High)

**Root cause.** A `resolved` gap only required (a) a verbatim quote/clause from the answer, (b) at least one distinct confirmed fact, and (c) an acceptable assessment. Nothing tied the evidence or the fact to the gap topic, so an email-routing quote plus an email fact could resolve a payment gap.

**Files changed.**
- `backend/src/validators/interviewValidator.js`
  - New `isTopicallyRelevantToGap`: token overlap using existing topic synonyms, plus concrete entity types (email address, money amount, date/quarter) for destination, budget/payment and timeline-style gaps.
  - `validateGapClassifications` resolved branch now requires **both** the cited gap evidence and at least one supporting confirmed fact to be topically relevant. Failure downgrades to `unresolved` (fail closed, never upgrades).

**Regression tests.** `backend/tests/gapEvidenceRelevance.test.js` (5 tests): unrelated verbatim evidence cannot resolve; relevant fact + irrelevant evidence cannot resolve; short relevant evidence (`Stripe`) still resolves; email address resolves a destination gap; relevance is checked per gap with two gaps in one turn.

**Before/after.** Before: gap `missing:0` (“Payment gateway and provider”) resolved using `sales@example.com` evidence and an email fact. After: the same classification becomes `unresolved`, `stillUnresolved` contains the payment gap, interview is `needs_freelancer_review`.

**Commands.** Focused → 5/5. Full backend after H-01 → 105/105.

**Limitations.** This is a deterministic lexical/entity gate, not full semantic understanding. Evidence that deliberately uses the gap’s own vocabulary can still pass; the gate can only reject, never confirm, so ambiguous cases fall to review.

**Status: FIXED AND VERIFIED.**

---

### H-04 — Gap status was non-monotonic (High)

**Root cause.** `summarizeGapStatuses` let the most recent evaluation overwrite any earlier one. A gap resolved on turn 2 could become `unresolved` (or `deferred`) on turn 3, and a declined gap could be re-opened, breaking the persisted report and the recovery snapshot.

**Files changed.**
- `backend/src/validators/interviewValidator.js` — `summarizeGapStatuses` ignores later evaluations once a gap is terminal (`resolved`/`declined`). Non-terminal progress (`unresolved`/`deferred` → terminal) is still allowed. First terminal record and its provenance are preserved.

Recovery uses the same function (`geminiInteractions.ensureActiveOrRecoveredInteraction` and `previousGapStatuses`), so recovered conversations observe the same monotonic state.

**Regression tests.** `backend/tests/gapStatusMonotonicity.test.js` (5 tests): resolved cannot regress to unresolved/deferred; declined cannot be overturned by a later resolve; unresolved → resolved still works; direct `summarizeGapStatuses` preserves the first terminal evaluation and its evidence/fact provenance.

**Commands.** Focused → 5/5. Full backend after H-04 → 110/110.

**Limitations.** Monotonicity is session-scoped. A genuine client reversal (declined, then changes their mind) cannot re-open the gap in the same session; it requires a new interview/brief. This is the intended fail-safe direction.

**Status: FIXED AND VERIFIED.**

---

### M-04 — Gemini/NIM provider parity (Medium)

**Root cause.** Gemini turns sent `gapRegistry` **and** `previousGapStatuses`; the NIM fallback sent only `gapRegistry`. NIM therefore had no authoritative prior status and could re-litigate settled/declined gaps.

**Files changed.**
- `backend/src/services/nvidiaNim.js` — imports `buildGapRegistry`/`summarizeGapStatuses`, builds the registry once, and adds `previousGapStatuses` to the NIM turn payload.

**Regression tests.** `backend/tests/providerParity.test.js` (2 tests): NIM payload carries authoritative (and monotonic) previous statuses; Gemini and NIM receive identical gap ids and `previousGapStatuses` for the same session. Uses a stubbed `fetch`; no live NIM call.

**Commands.** Focused → 2/2. Full backend after M-04 → 112/112.

**Limitations.** NIM still does not receive the full shared knowledge library (it has no knowledge repository in the fallback wiring). That is a pre-existing architectural difference, not a regression, and was left unchanged.

**Status: FIXED AND VERIFIED.**

---

### M-01 — Hardcoded critical/high-impact keyword gate (Medium)

**Root cause.** `isCriticalOrHighImpactGap` both excluded minor items **and** required one of a fixed set of keywords (auth, payment, hosting, budget, …). Material findings such as “Refund and cancellation policy”, “Content migration plan” or “Legal terms” were silently dropped from the registry and from freelancer review.

**Files changed.**
- `backend/src/validators/interviewValidator.js` — replaced with `isMaterialGap`, which excludes only explicitly optional/cosmetic wording (`optional`, `nice to have`, `minor`, `cosmetic`, `font`, `color palette`). All four call sites updated (registry + legacy candidate lists for missing/unclear).

**Regression tests.** `backend/tests/gapMateriality.test.js` (5 tests): non-whitelisted material gap registered; optional/cosmetic excluded; non-whitelisted gap reaches review (structured path); legacy path keeps it open; keyword-bearing gaps unchanged.

**Fixture change.** `backend/tests/interview.test.js`: the invoice-format ambiguity was previously excluded by the keyword gate, so the lifecycle test could complete while ignoring it. The client answer now genuinely addresses PDF invoices and the test asserts the second confirmed fact. Completion behaviour is still exercised.

**Commands.** Focused → 5/5. Full backend after fixture update → 117/117.

**Limitations.** A very large finding set can exceed the `gapEvaluations` schema cap of 20; unevaluated gaps then stay open (fail closed). The analysis prompt caps findings at 6 missing + 6 unclear, so normal briefs stay below the cap.

**Status: FIXED AND VERIFIED.**

---

### M-02 — Structured mode dropped the confirmed-topics fallback (Medium)

**Root cause.** The structured reconciliation branch ignored `confirmedFromInterview`, so a gap the model never evaluated was always re-added even when confirmed interview facts already covered its topic. The legacy branch had the correct fallback.

**Files changed.**
- `backend/src/validators/interviewValidator.js` — structured reconciliation skips a gap when `gap.evaluated === false` and its topic is covered by confirmed interview facts. A gap the model explicitly marked `unresolved` is **not** closed by keywords.

**Regression tests.** `backend/tests/gapConfirmedTopicFallback.test.js` (3 tests): unevaluated, fact-covered gap is not re-opened; explicitly unresolved gap still fails closed despite overlap; legacy fallback unchanged.

**Commands.** Focused → 3/3. Full backend after M-02 → 120/120.

**Status: FIXED AND VERIFIED.**

---

### M-03 — Reconciliation dedupe lost gap metadata (Medium)

**Root cause.** In structured reconciliation, a gap already present in `unresolvedItems` (often from the model’s raw `stillUnresolved`) hit the `alreadyTracked` branch and was skipped, so the tracked item never received `gapId`, `resolutionStatus`, `reasoning`, `evidenceQuote`, or the backend’s high impact.

**Files changed.**
- `backend/src/validators/interviewValidator.js` — dedupe now merges metadata into the matched tracked item (existing item or a pending addition) without duplicating it or overwriting an existing id.

**Regression tests.** `backend/tests/gapReconciliationMetadata.test.js` (3 tests): raw item gains gap id/status/impact/reasoning; deferred gap merges into a pre-existing item and keeps backend high impact; no duplicate items when the id already matches.

**Commands.** Focused → 3/3. Full backend after M-03 → 123/123.

**Status: FIXED AND VERIFIED.**

---

### L-01 — Dead write of `q.gapId` (Low)

**Root cause.** `validateAndAssembleBrief` wrote `q.gapId` onto clarification questions after construction. Nothing read it; gap ids are derived from `target` by `buildGapRegistry`, so the write was dead and risked future divergence.

**Files changed.**
- `backend/src/validators/analysisValidator.js` — removed the write block, left a comment documenting the derived-id design.

**Regression tests.** `backend/tests/validation.test.js` — new test asserts persisted clarification questions have no own `gapId` and still carry `target`.

**Commands.** Focused validation suite → 10/10. Full backend after L-01 → 124/124.

**Status: FIXED AND VERIFIED.**

---

### L-02 — Latent gap-ID mismatch fallback (Low)

**Root cause.** When `findingId` could not be matched and no valid index existed, `resolveTargetGapId` returned `${kind}:${findingId}`. Registry ids are index-based, so this could never match a real gap and could create a phantom registry entry from a clarification question.

**Files changed.**
- `backend/src/validators/interviewValidator.js` — returns `null` for unresolvable targets; phantom ids are no longer fabricated.

**Regression tests.** `backend/tests/gapTargetResolution.test.js` (5 tests): matching findingId → index id; unknown findingId → no phantom gap; out-of-range index → dropped; legacy numeric index still works; context target still works.

**Commands.** Focused → 5/5. Full backend after L-02 → 129/129.

**Status: FIXED AND VERIFIED.**

---

### L-03 — Pre-upgrade recovery could have an empty gap registry (Low)

**Root cause.** Recovery used `handoverForRecovery.gapRegistry || []`, where the handover came from `session.handoverContext`. Sessions created before gap tracking have no registry (or an empty one), so recovery sent an empty registry and no prior statuses.

**Files changed.**
- `backend/src/services/geminiInteractions.js` — recovery rebuilds the authoritative registry from `briefContext.findings` + `clarificationQuestions`, sets `gapTrackingVersion: 2`, and uses that registry for both the handover and `previousGapStatuses`.

**Regression tests.** `backend/tests/recoveryGapRegistry.test.js` (2 tests, stubbed Gemini client): pre-upgrade handover recovers a populated registry and unresolved statuses; an explicitly empty stored registry is replaced with the authoritative one.

**Commands.** Focused → 2/2. Full backend after L-03 → 131/131.

**Status: FIXED AND VERIFIED.**

---

### D-06 — Knowledge-library minimum count (Deferred)

**Root cause.** `loadFullKnowledgeLibrary` defaulted `expectedMinCount = 1`, and all four Gemini call sites omitted it. Any non-empty partial library passed, silently degrading every conversation.

**Inspection evidence.**
- `docs/knowledge_library/consolidated_lessons_v2.json` contains **90** lessons with unique ids, principles and scopes (asserted by test).
- The production repository (`trainingRepository.listActiveLessons`) filters `active = true`; the invariant is 90 active lessons.
- All four call sites in `geminiInteractions.js` (developer analysis, interview start, interaction open, recovery) now pass the constant explicitly; the loader default is also 90.

**Files changed.**
- `backend/src/training/knowledgeRetriever.js` — export `EXPECTED_ACTIVE_LESSONS = 90`; default changed from 1 to that constant.
- `backend/src/services/geminiInteractions.js` — explicit `expectedMinCount: EXPECTED_ACTIVE_LESSONS` at all four call sites.
- `backend/tests/geminiInteractions.test.js` — the provider-lifecycle mock now pads its fixture to the 90-lesson contract instead of weakening the loader.

**Regression tests.** `backend/tests/knowledgeLibraryMinimum.test.js` (4 tests): real library file has 90 unique lessons; 89 active lessons → `KNOWLEDGE_LIBRARY_INCOMPLETE` 503; 90 → `loadedCount: 90`; Gemini start rejects 89 lessons, proving the call site (not only the default) enforces the contract.

**Commands.** Focused (3 files) → 6/6. Full backend after D-06 → 135/135.

**Limitations.** Production Supabase is not accessible in this environment, so the live `active = true` row count cannot be queried. The source library and the loader/call-site contract are verified. If production is missing lessons, Gemini requests now fail closed with 503 instead of running on a partial library.

**Status: FIXED AND VERIFIED (with the production-count limitation above).**

---

### D-08 — Recommendation approval sent an unsupported source ID (Deferred)

**Root cause.** The full chain was: interview validator creates `aiRecommendations` with UUIDs in `session.report`; `FinalRequirementsReport` approval built a deliverable with `sourceType: 'client_clarification'` and `sourceId: rec.id`; the PATCH schema only allowed `original_request`/`client_clarification`; `validateDeliverableSources` checked that id against confirmed facts, so the AI recommendation UUID never matched and the PATCH returned `400 INVALID_DELIVERABLE_SOURCE`. Approval could never persist.

**Fix (contract, not weakened validation).**
- `backend/src/schemas/briefSchemas.js` — new `ai_recommendation` source type.
- `backend/src/validators/analysisValidator.js` — `validateDeliverableSources` accepts recommendation ids; an `ai_recommendation` deliverable is valid only if its `sourceId` is a persisted recommendation id from that brief’s latest interview report.
- `backend/src/routes/briefs.js` — passes `latestInterview.report.aiRecommendations.map(r => r.id)` into validation (the report was already fetched).
- `frontend/src/components/FinalRequirementsReport.jsx` — sends `sourceType: 'ai_recommendation'` on approval and labels the approved deliverable distinctly.
- `frontend/src/components/EditableBriefPanel.jsx` — renders the new provenance label.

Client-confirmation validation is unchanged: a recommendation id still cannot pass as `client_clarification`, and an interview fact id cannot pass as `ai_recommendation`.

**Regression tests.** `backend/tests/recommendationApproval.test.js` (4 tests, route-level through `createApp`): approval persists with `ai_recommendation` provenance; unknown recommendation id → 400; interview fact id as recommendation → 400; client-clarification validation unchanged (valid fact 200, recommendation id 400).

**Commands.** Focused → 4/4. Full backend → 139/139. Frontend tests → 4/4. Frontend build → success.

**Limitations.** If the latest interview report is deleted/regenerated, re-submitting an existing `ai_recommendation` deliverable in a later PATCH will fail validation, because its recommendation id no longer exists. This is fail-closed and was not changed.

**Status: FIXED AND VERIFIED.**

---

## 4. Final test summary

| Check | Command | Result |
| --- | --- | --- |
| Backend suite | `cd backend && npm test` | 139/139 pass, 0 fail |
| Frontend suite | `cd frontend && npm test` | 4/4 pass, 0 fail |
| Frontend build | `cd frontend && npm run build` | success |
| H-03 focused | `node --test tests/gapDecisionScope.test.js` | 8/8 |
| H-01 focused | `node --test tests/gapEvidenceRelevance.test.js` | 5/5 |
| H-04 focused | `node --test tests/gapStatusMonotonicity.test.js` | 5/5 |
| M-04 focused | `node --test tests/providerParity.test.js` | 2/2 |
| M-01 focused | `node --test tests/gapMateriality.test.js` | 5/5 |
| M-02 focused | `node --test tests/gapConfirmedTopicFallback.test.js` | 3/3 |
| M-03 focused | `node --test tests/gapReconciliationMetadata.test.js` | 3/3 |
| L-01 focused | `node --test tests/validation.test.js` | 10/10 |
| L-02 focused | `node --test tests/gapTargetResolution.test.js` | 5/5 |
| L-03 focused | `node --test tests/recoveryGapRegistry.test.js` | 2/2 |
| D-06 focused | `node --test tests/knowledgeLibraryMinimum.test.js tests/geminiInteractions.test.js tests/fullLibraryInteractions.test.js` | 6/6 |
| D-08 focused | `node --test tests/recommendationApproval.test.js` | 4/4 |

All commands preserved exit status with `set -o pipefail`.

---

## 5. Changed files

Backend source:
- `backend/src/validators/interviewValidator.js`
- `backend/src/validators/analysisValidator.js`
- `backend/src/services/geminiInteractions.js`
- `backend/src/services/nvidiaNim.js`
- `backend/src/training/knowledgeRetriever.js`
- `backend/src/schemas/briefSchemas.js`
- `backend/src/routes/briefs.js`
- `backend/src/routes/interview.js` (pre-existing uncommitted change, preserved)
- `backend/src/schemas/interviewSchemas.js` (pre-existing uncommitted change, preserved)

Frontend source:
- `frontend/src/components/FinalRequirementsReport.jsx`
- `frontend/src/components/EditableBriefPanel.jsx`

Tests added:
- `backend/tests/gapDecisionScope.test.js`
- `backend/tests/gapEvidenceRelevance.test.js`
- `backend/tests/gapStatusMonotonicity.test.js`
- `backend/tests/providerParity.test.js`
- `backend/tests/gapMateriality.test.js`
- `backend/tests/gapConfirmedTopicFallback.test.js`
- `backend/tests/gapReconciliationMetadata.test.js`
- `backend/tests/gapTargetResolution.test.js`
- `backend/tests/recoveryGapRegistry.test.js`
- `backend/tests/knowledgeLibraryMinimum.test.js`
- `backend/tests/recommendationApproval.test.js`
- `backend/tests/gapResolutionSemantic.test.js` (pre-existing untracked H-02/feature suite, preserved)

Tests updated (fixtures, with reasoning above):
- `backend/tests/fix2GapResolutionIds.test.js` (H-03: answer now addresses the HIPAA gap)
- `backend/tests/interview.test.js` (M-01: answer now addresses the newly material invoice gap)
- `backend/tests/geminiInteractions.test.js` (D-06: knowledge mock pads to 90)
- `backend/tests/validation.test.js` (L-01 assertion)

---

## 6. Remaining known risks

1. **H-01 relevance is lexical/entity-based, not true semantic inference.** Adversarial evidence using the gap’s own vocabulary can still pass. The gate only rejects; it never confirms.
2. **Legacy decline association is lexical.** Legacy sessions without per-gap evidence may escalate a legitimate but paraphrased decline to freelancer review (fail-closed).
3. **Monotonic statuses prevent in-session reversals.** A client changing their mind after a decline needs a new interview/brief.
4. **D-06 cannot be confirmed against production rows locally.** If production has fewer than 90 active lessons, every Gemini-backed conversation now returns 503 by design.
5. **Registry can exceed the 20-evaluation schema cap** for unusually large finding sets (M-01 broadened inclusion); unevaluated gaps remain open and escalate to review rather than silently closing.
6. **D-08 re-validation depends on the latest interview report.** Approved AI-recommendation deliverables cannot be re-submitted after the report/recommendation disappears.
7. **Frontend changes were built, not visually inspected in a browser.** The new provenance labels follow the existing label patterns.

---

## 7. Additional bugs discovered

No unrelated defects were found while implementing the authorized backlog. Two pre-existing behaviours were documented but left unchanged because they are outside this remediation’s scope:
- NIM fallback does not receive the full shared knowledge library (architectural difference from Gemini).
- Approved AI-recommendation deliverables depend on the interview report retaining the recommendation id.

---

## 8. Safety confirmation

- No live Gemini or NVIDIA NIM API calls were made. Provider tests stub `fetch`/the Gemini client.
- No production Supabase reads or writes occurred; all repositories in tests are in-memory fakes.
- No database migrations, deployments, publishes, commits or pushes were performed.
- No `.env`, credential or secret files were read or modified.
- The knowledge library contents were not changed; the 90 lessons and source mappings are intact.
- The NVIDIA NIM implementation and fallback remain in place.
- Pre-existing uncommitted changes (gap-resolution feature work and H-02 tests) were preserved.

---

## 9. Follow-up caveat investigation (2026-12-10)

Four outstanding caveats were re-investigated independently (code inspection, focused tests, and route-level repros with stubbed repositories; no production data was accessed).

### 9.1 D-06 — knowledge-library minimum (classification: deployment dependency)

Verified:
- `EXPECTED_ACTIVE_LESSONS = 90` (`backend/src/training/knowledgeRetriever.js:196`); the loader default is that constant (`:206`), and all four Gemini call sites pass `expectedMinCount: EXPECTED_ACTIVE_LESSONS` explicitly (`backend/src/services/geminiInteractions.js:136,203,264,361`).
- Fewer than 90 active lessons (or a non-array result) throws `KNOWLEDGE_LIBRARY_INCOMPLETE` with `statusCode: 503` (`knowledgeRetriever.js:246-254`); a lesson missing required fields also fails 503 (`:270`). The throw happens before any Gemini `interactions.create` call in each call site.
- Source library `docs/knowledge_library/consolidated_lessons_v2.json` contains 90 lessons with 90 unique ids (direct count; asserted by test D-06.1).
- Production wiring supplies the knowledge repository: `src/index.js:17` creates `createSupabaseTrainingRepository()`, and routes pass it into the four call sites.

Not verified (constraint: no production access): the production `knowledge_lessons` row count (the repository query filters `active = true`; the requirement is at least 90 active rows).

Additional observation (deployment dependency): when `knowledgeRepository` is null, `loadFullKnowledgeLibrary` returns `{enabled:false}` and the 90-lesson check is bypassed (probe: `startInterviewWithGemini` with `knowledgeRepository: null` succeeded). The contract is enforced only when a repository is wired.

Commands: `node --test tests/knowledgeLibraryMinimum.test.js tests/geminiInteractions.test.js tests/fullLibraryInteractions.test.js` → 6/6 (knowledgeLibraryMinimum: 4/4).

### 9.2 H-03 — HIPAA decline fixture (classification: known limitation)

Verified:
- Updated fixture (`backend/tests/fix2GapResolutionIds.test.js`, test "declinedGapIds marks gap declined...") answer now mentions "HIPAA Business Agreement", topically associated with the gap "HIPAA Business Agreement". With the fixture registry, `collectLegacyGapOutcomes` honours the decline (`declined` contains `missing:0`); an answer with no topical overlap ("No, we do not need that contract.") does not (`declined` empty).
- Stricter structured rule: a decline is honoured only when the cited evidence (quote/clause) for that gap carries the decline signal. Gap-cited evidence → gap status `declined`, interview `completed`; unrelated evidence → gap `unresolved`, interview `needs_freelancer_review`.
- The stricter requirement does not reject legitimate answers: the updated fixture decline and a structured decline citing gap evidence are accepted (probe).
- Known limitation: association is lexical (`isTopicCoveredByText`), so a legitimate decline whose answer shares no topic token with the gap is rejected (fail-closed to freelancer review).
- Pre-existing observation (not introduced here): in the legacy-only path, a decline is removed from `stillUnresolved` while `report.gapStatuses` still lists the gap as `unresolved`, because the legacy-to-`gapStatuses` status application is gated on `structuredGapMode` (`backend/src/validators/interviewValidator.js:1016`). That gate exists in the pre-remediation code as well.

Commands: `node --test tests/fix2GapResolutionIds.test.js tests/gapDecisionScope.test.js` → 12/12 (4 + 8).

### 9.3 D-08 — regeneration of the latest interview report (classification: confirmed defect, lifecycle)

Verified:
- Contract: `PATCH /api/briefs/:id` with `deliverables` re-fetches the latest interview session (`backend/src/routes/briefs.js:213-214`) and validates each deliverable against that report's `aiRecommendations` ids (`backend/src/validators/analysisValidator.js:392`).
- Route-level repro (stubbed repository): a brief already containing an approved deliverable `{sourceType:'ai_recommendation', sourceId: R1}`; when the latest interview report does not contain R1, re-sending that deliverable → 400 `INVALID_DELIVERABLE_SOURCE`; when R1 is present in the latest report → 200.
- Supersession is possible: `POST /briefs/:id/interview` creates a new session for the brief and only closes prior open sessions (`backend/src/routes/interview.js:179`; `closeOpenInterviewSessions` closes only `pending`/`in_progress`); `getLatestInterviewSessionByBriefId` orders by `created_at` desc, so a new session becomes latest and drops the old recommendation ids.
- Consequence: the brief retains the approved deliverable, so any later PATCH that re-sends the deliverables array (frontend sends the full list when any deliverable changes) fails with 400, blocking brief edits.
- Within the same session, recommendation ids are stable (recommendations accumulate across turns).
- Classification: the fail-closed rejection of ids absent from the latest report is intentional (comment at `backend/src/routes/briefs.js:219-220`). The lifecycle break (a superseded, previously approved recommendation id no longer validates on re-submission) is a confirmed defect.

Commands: `node --test tests/recommendationApproval.test.js` → 4/4; repro as described above.

### 9.4 Frontend verification (classification: outside the backend audit)

- Frontend tooling: only `node --test` (4/4 pass) and `vite build` (success; `dist/assets/index-Fn-5luEl.js`, 315.70 kB). No playwright/puppeteer/jsdom — no browser-level or visual verification was performed. The provenance label changes in `frontend/src/components/FinalRequirementsReport.jsx` and `frontend/src/components/EditableBriefPanel.jsx` are covered by frontend logic tests only.
