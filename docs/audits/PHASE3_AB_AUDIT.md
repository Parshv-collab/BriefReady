# BriefReady — Phase 3, Task 1: A/B Evaluation Audit

> **Scope & Holds:** Inspection-only audit of [ab_results_pilot.json](file:///home/parshv-chandaria/.gemini/antigravity/brain/809fdf41-2729-4538-b9b2-e6bd1475d547/scratch/ab_eval/ab_results_pilot.json), [ab_blinded_pilot.json](file:///home/parshv-chandaria/.gemini/antigravity/brain/809fdf41-2729-4538-b9b2-e6bd1475d547/scratch/ab_eval/ab_blinded_pilot.json), and [run_ab_eval.mjs](file:///home/parshv-chandaria/.gemini/antigravity/brain/809fdf41-2729-4538-b9b2-e6bd1475d547/scratch/run_ab_eval.mjs). Zero Gemini calls, zero Supabase writes, `knowledge_retrieval_enabled = false`, `0` active lessons.

---

## 1. Experimental Conditions Verification

| Check | Scenario 1 (Healthcare) | Scenario 2 (Bakery) | Verified? |
| :--- | :--- | :--- | :---: |
| **Test A lessons injected** | `0` (`lessonsInjectedCount: 0`) | `0` (`lessonsInjectedCount: 0`) | **Yes** |
| **Test B lessons injected** | `90` (`lessonsInjectedCount: 90`) | `90` (`lessonsInjectedCount: 90`) | **Yes** |
| **Model used across both conditions** | `gemini-3.1-flash-lite` | `gemini-3.1-flash-lite` | **Yes** |
| **Identical `originalRequest` & `intakeContext`** | Identical | Identical | **Yes** |
| **Identical `clientPersonaAndContext` & simulator prompt** | Identical | Identical | **Yes** |
| **Simulator isolated from 90 lessons & dev analysis** | Isolated (`store: false`) | Isolated (`store: false`) | **Yes** |
| **First question generated with production-equivalent path** | **No** (see Defect C1) | **No** (see Defect C1) | **No** |

**Key Harness Finding:** `generateFirstQuestionWithGemini` ran as a separate `store: false` call **before** `ensureClientInteractionOnOpen`, using `INTERVIEW_START_PROMPT` without the 90-lesson library in Test B (and using `gemini-3.1-flash-lite` instead of production's NVIDIA NIM `startInterviewQuestion`).

---

## 2. Scenario-by-Scenario Discrepancy Table

| Discrepancy | Observed in Test A (Baseline) | Observed in Test B (Full Library) | Root Cause |
| :--- | :--- | :--- | :--- |
| **Practice Management Software** | Client simulator named **"Open Dental"** (Turn 2) | Client simulator described **"basic practice management software"** (Turn 2) | `clientPersonaAndContext` did not specify a software name; stochastic LLM simulator improvised differently in A vs B. |
| **Auth / HIPAA Coverage (Healthcare)** | Asked about login/MFA in Turn 3 → SMS MFA confirmed; HIPAA never asked | Developer Analysis flagged `m2: Authentication and Compliance` + Q4 (HIPAA), **but Interview never asked auth/HIPAA** (asked timeline/budget in T3, wrap-up in T4) | `buildDeveloperToClientHandover` passes `findings.missing` (not `clarificationQuestions`); Gemini chose timeline/budget in T3 and marked `complete` in T4 without covering `m2`. |
| **Contact Form Destination (Bakery)** | Dev Analysis caught `m2: Contact Form Destination`; T1 asked and confirmed `hello@portlandbakes.example` | Dev Analysis listed **only** `m1: Domain and Hosting`; Interview never asked where contact form emails go | Dev Analysis omitted `Contact Form Destination` from `findings.missing`, so the client interview had no gap prompt for it and wrapped up in 2 turns. |
| **Domain/Hosting Assistance (Bakery)** | Client said *"don't need extra help there"* (T2) | Client said *"just need help getting that connected to a simple hosting service"* (T1) | Stochastic simulator contradicted its own persona/Test A stance on hosting assistance. |
| **Unresolved Items Count (`stillUnresolved`)** | `[]` (`0` items) | `[]` (`0` items) | When Gemini outputs `decision: "complete"` with `stillUnresolved: []`, the backend validator does not reconcile unaddressed `findings.missing` (e.g., Auth/HIPAA in Healthcare B; Contact Form Destination in Bakery B). |

---

## 3. Requirement Traceability Audit

### Scenario 1 — Regulated Healthcare Patient Portal
- **Original Request:** Patient portal for dental clinic: existing patients book cleanings, view visit summaries, view invoices (`projectType: "Web App"`, `targetAudience: "clinic patients"`).
- **Test A Traceability:**
  - *Dev Confirmed (4):* Dental clinic portal, book cleanings, view summaries, view invoices. *Dev Missing (3):* Scheduling integration, Auth/Security, Payment processing.
  - *Interview (4 turns):* Answered payment (`in person`), PMS (`Open Dental` — simulator-improvised), auth (`SMS OTP`), deadline (`Nov 15, 2027`).
  - *Report:* `6` confirmed facts, `stillUnresolved: []`, `5` recommendations (including `"Use the Open Dental API"`), `1` pending deliverable (`Patient Portal UI`).
  - *Issue:* `pendingBriefSuggestions.summary` states `"integrated with Open Dental"`, reflecting simulator improvisation rather than an original-request fact.
- **Test B Traceability:**
  - *Dev Confirmed (4):* Same 4 items. *Dev Missing (3):* PMS integration, Auth & Compliance (PHI/HIPAA), Payment Gateway.
  - *Interview (4 turns):* Answered payment (`in person`), PMS (`outdated, sit alongside`), deadline/budget (`Nov 15, 2027`, cost-effective), privacy/UI (`older patients`, open to secure alternative to emailing X-ray notes).
  - *Report:* `11` confirmed facts, `stillUnresolved: []`, `6` recommendations, `2` pending deliverables (`Accessible Patient Dashboard`, `Secure Document Viewer`, both traced via `sourceFactId`).
  - *Issue:* **Authentication (`m2`) and HIPAA/compliance confirmation were never asked** in Turns 1–4, yet `stillUnresolved` is `[]`.

### Scenario 2 — Straightforward Bakery Marketing Website
- **Original Request:** 1-page static marketing site (Hero, Menu, Opening Hours, Contact Form); copy & photos ready in Google Doc (`$1,200`, `2 weeks`, Portland).
- **Test A Traceability:**
  - *Dev Missing (2):* Domain/Hosting, Contact Form Destination.
  - *Interview (3 turns):* Confirmed `hello@portlandbakes.example`, `portlandbakes.example` + no hosting help needed, `2 weeks`.
  - *Report:* `4` confirmed facts, `stillUnresolved: []`, `1` pending deliverable (`Contact Form Integration`).
  - *Issue:* **Duplicated recommendations** (`"Use a specialized static hosting service like Netlify or Vercel."` and `"Use a standard static host like Netlify or GitHub Pages."`).
- **Test B Traceability:**
  - *Dev Missing (1):* Domain/Hosting only (**missed Contact Form Destination**).
  - *Interview (2 turns):* Confirmed `portlandbakes.example` + needs hosting setup help, end of next week, mobile speed.
  - *Report:* `5` confirmed facts, `stillUnresolved: []`, `2` distinct recommendations, `2` pending deliverables (`Domain DNS Configuration`, `Optimized Mobile-Responsive Layout`).
  - *Issue:* **Missed Contact Form Destination** entirely while reporting `completed` and `stillUnresolved: []`.

---

## 4. Confirmed Defects vs. Possible Defects

### Confirmed Defects
1. **C1 — First-question path bypasses Test B's 90-lesson context:** `generateFirstQuestionWithGemini` ran before `ensureClientInteractionOnOpen` with `store: false` and without the 90-lesson library.
2. **C2 — Stochastic client simulator introduces confounding variance:** The simulator improvised `"Open Dental"` vs `"unnamed outdated software"` and flipped hosting help (`"don't need help"` vs `"just need help"`), making A vs B comparisons non-equivalent.
3. **C3 — Unaddressed `findings.missing` silently vanish from `stillUnresolved`:** When the AI sets `decision: "complete"` with `stillUnresolved: []`, unanswered `findings.missing` (e.g., Auth/HIPAA in Healthcare B, Contact Form Destination in Bakery B) are not surfaced as unresolved items.
4. **C4 — Duplicated AI recommendations in Test A (Bakery):** Baseline emitted two nearly identical static-hosting recommendations without deduplication.

### Possible Defects
1. **P1 — `clarificationQuestions` not forwarded in `handoverContext`:** `buildDeveloperToClientHandover` forwards `findings.missing` and `findings.unclear`, not `clarificationQuestions`, which may cause high-priority developer questions (e.g. HIPAA) to be deprioritized during the interview.
2. **P2 — Premature interview completion in Test B (Bakery):** Having the "Avoid unnecessary questions" lesson in context may encourage wrapping up in 2 turns even when a developer analysis missed a genuine gap (`Contact Form Destination`).

---

## 5. Evaluation Method Assessment & Corrected Protocol

### Why the Current Pilot Cannot Support a Fair A/B Comparison
Because the client simulator is an unseeded, stochastic LLM responding differently to different phrasing (and inventing new facts like `"Open Dental"` or changing hosting needs between runs), **Test A and Test B did not receive comparable client behavior**. Combined with C1 (first question lacking the 90 lessons in Test B), observed differences conflate **library effect** with **simulator variance**.

### Corrected Evaluation Protocol
To isolate the effect of the 90-lesson library while keeping adaptive questioning:
1. **Unify First-Question Context:** Generate the opening question inside the initialized interaction (or pass the 90 lessons in Test B's `startInterviewQuestion` call) so Turn 0 reflects the condition.
2. **Deterministic Scenario Fact Sheet + Controlled Response Policy (or Fixed-Turn Replay for Developer/Report Scoring):**
   - **Option 1 (Adaptive Turn-by-Turn with Strict Fact Sheet):** Give the simulator a **closed, complete JSON fact sheet** (no inventing software names like `"Open Dental"`, explicit rule: *"if a detail is not in your fact sheet, say 'I don't know / not decided yet'"*) and `temperature: 0`.
   - **Option 2 (Fixed-Input Replay for Direct Scoring):** Pair each scenario with a standardized multi-turn client response script keyed by topic (Auth, Payment, PMS, Email Security, Timeline) for reproducible rubric scoring of fact extraction, unresolved tracking, and recommendation quality—alongside a separate blinded adaptive-question quality check.
3. **Cross-Check `stillUnresolved`:** Verify against a shared checklist of required scenario topics rather than trusting `stillUnresolved: []`.

---

## 6. Prioritized Changes Required Before Another Experiment

1. **P0 — Fix `stillUnresolved` reconciliation (or audit check):** Ensure unaddressed `findings.missing` / `unclear` items are not silently dropped when `decision === 'complete'`.
2. **P0 — Lock closed `clientFactSheet` + `temperature: 0` in the simulator** (eliminates invented facts like `"Open Dental"` and contradictory hosting answers).
3. **P1 — Pass the 90-lesson library to Test B's first-question generation** so Turn 1 reflects the full-library condition.
4. **P1 — Include `clarificationQuestions` (or high-priority gaps) in `handoverContext`** so the client interviewer does not miss developer-flagged compliance/auth gaps.
5. **P2 — Deduplicate `aiRecommendations`** before finalizing the report.

---

**Audit complete. No fixes implemented, no experiments run, `knowledge_retrieval_enabled = false`. Waiting for your explicit approval.**
