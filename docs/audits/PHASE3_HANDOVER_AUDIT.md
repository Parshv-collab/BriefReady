# BriefReady — Phase 3, Task 3: Developer-to-Client Handover Audit

> **Scope & Holds:** Inspection-only audit of the production handover and question-selection pipeline. Zero Gemini API calls, zero Supabase writes/migrations, zero production code changes, Task 2 completion guard preserved, `knowledge_retrieval_enabled = false`, `0` active lessons.

---

## 1. Actual Production Data Flow

1. **Developer Analysis (`POST /api/analyze`):**
   - [briefs.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/routes/briefs.js#L42-L74) calls `runDeveloperAnalysisWithGemini` ([geminiInteractions.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/geminiInteractions.js#L103-L153)) when `useGeminiInteractions` is enabled.
   - Loads `loadFullKnowledgeLibrary` (returns `[]` while `knowledge_retrieval_enabled = false`), calls `ai.interactions.create({ store: true })` with `SYSTEM_PROMPT`, validates via `validateAndAssembleBrief`, and persists `findings` (`confirmed`, `unclear`, `missing`), `clarification_questions`, `editable_brief`, `developer_interaction_id`, and `developer_history` in Supabase.
2. **Interview Link Creation & First Question (`POST /api/briefs/:id/interview`):**
   - [interview.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/routes/interview.js#L151-L157) calls `startInterviewWithAI({ originalRequest, intakeContext, findings })` (wired in [index.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/index.js#L24) to NVIDIA NIM `startInterviewQuestion`, using `INTERVIEW_START_PROMPT`).
   - Saves `currentQuestion` with `status: 'pending'` and `clientInteractionId: null`.
3. **Client Link Open & Handover (`GET /api/interview/:token`):**
   - [interview.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/routes/interview.js#L318-L329) calls `ensureClientInteractionOnOpen` ([geminiInteractions.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/geminiInteractions.js#L159-L238)).
   - [supabase.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/db/supabase.js#L354-L384) (`getPublicBriefContext`) supplies `originalRequest`, `intakeContext`, `findings`, `clarificationQuestions`, `editableBrief`, `clarifiedFacts`, and `developerHistory`.
   - `buildDeveloperToClientHandover` ([geminiInteractions.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/geminiInteractions.js#L42-L92)) constructs `handoverContext` with explicit separation between `originalClientRequest`, `latestApprovedBrief`, `confirmedRequirements`, `proposedUnapprovedSuggestions`, `unresolvedQuestionsAndMissingInfo` (including `highPriorityClarificationQuestions`), `intakeConstraints`, `developerConversationContext`, and `sharedReasoningLessons`.
   - Initializes a separate client Gemini interaction (`store: true`) with `handoverContext` and `openingQuestion: session.currentQuestion`.
4. **Adaptive Turns & Question Selection (`POST /api/interview/:token/answer`):**
   - [interview.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/routes/interview.js#L394-L460) calls `continueClientInterviewWithGemini` ([geminiInteractions.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/geminiInteractions.js#L325-L376)), chaining `previous_interaction_id` with `{ instructions: INTERVIEW_TURN_PROMPT, currentQuestion, clientAnswer, answerClauses }`.
   - `validateAndAdvanceInterviewTurn` ([interviewValidator.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/validators/interviewValidator.js#L151-L675)) validates `evidenceClauseIndex` / `evidenceQuote` provenance, keeps `aiRecommendations` separate from `confirmedFromInterview`, and runs `reconcileDeveloperGaps` ([interviewValidator.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/validators/interviewValidator.js#L535-L549)) when finishing.

---

## 2. Findings on the 6 Audit Questions

1. **Do all high-priority developer questions reach the client interviewer?**
   - **At link open: Yes** (`highPriorityClarificationQuestions` added in Task 2 at `geminiInteractions.js` L72–74).
   - **At first-question generation (`POST /briefs/:id/interview`): No** (`interview.js` L151–155 omits `clarificationQuestions` and uses NVIDIA NIM instead of Gemini + knowledge library).
2. **Are `findings.missing` and `findings.unclear` preserved?**
   - **Yes**, both are preserved immutably on `briefs` and forwarded inside `unresolvedQuestionsAndMissingInfo` (`geminiInteractions.js` L69–71).
3. **Are questions lost, duplicated, or deprioritised during handover?**
   - **Medium-priority and `context`-targeted questions** (e.g., `vague targetAudience` questions added by `analysisValidator.js`) are omitted from `highPriorityClarificationQuestions` (`geminiInteractions.js` L72–74).
   - Because `INTERVIEW_TURN_PROMPT` (`nvidiaNim.js` L199–202) explicitly emphasizes budget/timeline and a wrap-up question without listing `findings.missing` / `highPriorityClarificationQuestions` as completion prerequisites, Gemini can deprioritise developer-flagged gaps.
4. **Can the interviewer finish while important questions remain unanswered?**
   - **Mitigated at report level, not yet prevented mid-interview:** Task 2's `reconcileDeveloperGaps` prevents false `completed` status (routing to `needs_freelancer_review` with the gap in `stillUnresolved`), **but** Gemini can still emit `decision: "complete"` prematurely instead of asking the unanswered high-priority question on the next turn.
5. **Do original requirements, client-confirmed facts, and AI recommendations remain distinct?**
   - **Yes.** Verified in `buildDeveloperToClientHandover` (`geminiInteractions.js` L55–76) and `interviewValidator.js` (provenance-checked `confirmedFromInterview` vs `aiRecommendations` vs `pendingBriefSuggestions`).
6. **Does the current completion guard catch remaining omissions?**
   - **Mostly yes for `high` questions and critical `missing` keywords**, with two gaps: (a) standalone `findings.unclear` items without a matching `high`-priority question are not checked in `reconcileDeveloperGaps` (`interviewValidator.js` L224–250), and (b) `reconcileDeveloperGaps` uses keyword/synonym matching rather than tracking explicit question-ID resolution.

---

## 3. Confirmed Defects vs. Possible Defects

### Confirmed Defects
1. **H1 — Split first-question provider & missing context ([interview.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/routes/interview.js#L151-L155), [index.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/index.js#L24)):** `POST /briefs/:id/interview` calls NVIDIA NIM `startInterviewQuestion` without `clarificationQuestions` or the 90-lesson library, creating a context mismatch between Question 1 and Questions 2+.
2. **H2 — `INTERVIEW_TURN_PROMPT` lacks a developer-gap completion check ([nvidiaNim.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/nvidiaNim.js#L199-L202)):** Instructs Gemini to check budget/timeline and ask a wrap-up question before `complete`, but does not instruct it to verify all `findings.missing`, `findings.unclear`, and `highPriorityClarificationQuestions` before finishing.
3. **H3 — `clarificationQuestions` (medium/context) omitted from `handoverContext` ([geminiInteractions.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/geminiInteractions.js#L72-L74)):** Only `priority === 'high'` questions are forwarded; `context`-targeted vague-audience questions or `medium` questions are not explicitly listed.
4. **H4 — Completion guard flags omissions as `needs_freelancer_review` rather than asking the client ([interviewValidator.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/validators/interviewValidator.js#L535-L549)):** When Gemini prematurely sets `decision: "complete"`, the client session ends (`needs_freelancer_review`) instead of prompting the client with the missed high-priority question, and standalone `findings.unclear` items without a `high` question are not reconciled.

### Possible Defects
1. **P1 — Multi-turn attention drift on `previous_interaction_id` ([geminiInteractions.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/geminiInteractions.js#L353-L365)):** Subsequent turns do not pass a compact list of remaining unaddressed `missing`/`unclear` topics, relying purely on Gemini's retention of Turn 0's `handoverContext` + 90-lesson payload.

---

## 4. Prioritised Recommended Fixes

1. **P0 — Update `INTERVIEW_TURN_PROMPT` ([nvidiaNim.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/nvidiaNim.js#L199-L202)):** Require Gemini to check `findings.missing`, `findings.unclear`, and `clarificationQuestions` (not only budget/timeline) before asking the wrap-up question or setting `decision: "complete"`.
2. **P1 — Unify first-question generation & pass `clarificationQuestions`:** Pass `clarificationQuestions` into `startInterviewWithAI` (and use Gemini when `useGeminiInteractions` is enabled, or align handover/first-question context so Question 1 sees the same priorities and library).
3. **P1 — Forward all `clarificationQuestions` (with priority) in `buildDeveloperToClientHandover` ([geminiInteractions.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/services/geminiInteractions.js#L72-L74)):** Preserve `medium` and `context`-targeted questions alongside `high` ones.
4. **P2 — Extend `reconcileDeveloperGaps` ([interviewValidator.js](file:///home/parshv-chandaria/Downloads/briefready/backend/src/validators/interviewValidator.js#L224-L250)):** Also reconcile `findings.unclear` items so unresolved ambiguities cannot be silently dropped on `complete`.

---

## 5. Tests Needed Before Another A/B Experiment
1. First-question generation test verifying `clarificationQuestions` and full-library context (in Test B) are present on Question 1.
2. Handover completeness test verifying `high`, `medium`, and `context`-targeted clarification questions + `findings.unclear` + `findings.missing` all reach `handoverContext`.
3. Interview prompt/guard test verifying `findings.unclear` items without `high` questions are still caught by `reconcileDeveloperGaps`.
4. Controlled fixed-fact-sheet A/B harness test ensuring deterministic client simulator behavior across Test A and Test B.

---

**Audit complete. Production code untouched; awaiting approval before implementing P0–P2 fixes.**
