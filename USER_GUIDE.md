# User Guide

This guide walks through the delivered application. It describes what a user can do and where the
behaviour is implemented; it is not a specification. The authoritative source is the code in
`frontend/src/components/`, `frontend/src/api/briefsApi.js` and the backend routes listed in
[API Reference](API_REFERENCE.md).

## 1. Prerequisites

- The backend running (default `http://localhost:3001`; see [Setup and Deployment](SETUP_AND_DEPLOYMENT.md)).
- The frontend dev server running (default `http://localhost:5173`) or the production frontend build served
  by a host with SPA fallback for `/interview/*`.

## 2. Accounts: Sign Up, Sign In, Sign Out

Each freelancer has an individual account.

1. Open the app. If you are not signed in, the sign-in screen appears (client interview links are the
   only exception: they open the interview directly and never ask for an account).
2. Choose **Create an account**, enter your email and a password of at least 8 characters, and submit.
3. Sign in with the same email and password. The session is stored in `localStorage`
   (`briefready_session`) and is validated on every page load; it is refreshed automatically before it
   expires.
4. **Sign out** at the bottom of the sidebar. This clears the local session and revokes it on the server.
5. Your briefs, client labels, interviews, reports, and history belong to your account only. Signing in
   as a different account shows a different (empty or separate) workspace, and the backend rejects any
   request for another account's record.

An invalid or expired session returns you to the sign-in screen with a message; no data is shown while
signed out.

## 3. Workspace Overview (freelancer)

After signing in, the app shell offers navigation:

- **Dashboard** — workspace overview: stat cards (projects, links, conversions, losses), a conversion
  funnel, a pipeline mix (project stage chips: New Project, Awaiting Client, Interview in Progress,
  Brief Ready for Review, Needs Attention, Converted, Rejected), the Project Pipeline list, and recorded
  loss reasons.
- **New Request** — intake form.
- **Active Brief** — opens the workspace for the current active brief.
- **History** — opens the history drawer listing saved briefs for the workspace (created via
  `GET /api/briefs`).

Clicking a project in the Project Pipeline opens its workspace.

The workspace has four tabs:

| Tab | Contents |
| --- | --- |
| **Final Requirements Report** | Project overview (from the original request and intake context), the findings breakdown (Confirmed / Unclear / Missing with evidence quotes), open questions, AI recommendations, additional insights, and pending interview suggestions (suggested title, summary, deliverables, recommendations) with **Approve** (overwrite confirmation is shown when the proposed value differs from the current editable value) and **Dismiss** (confirmation dialog; dismissal is recorded in the report and can only be recovered by regenerating the interview report). Also the **Mark Reviewed** action. |
| **Client Interview & Transcript** | The shareable client interview link card (Copy Link), session state (create / reuse active session / regenerate). Regeneration is destructive and requires a second confirmation; a new link replaces the open session. Pending report suggestions can also be dismissed here. |
| **Source Evidence** | The original request preserved verbatim, contextual intake information (explicitly not treated as confirmed scope), and the findings with evidence. |
| **Editable Brief & Checklist** | Editable brief: title, summary, deliverables checklist (title, requirement status, completion status, provenance source, notes). Deliverable sources are validated (see [API Reference](API_REFERENCE.md) for `sourceType`/`sourceId` rules). Manual edits are tracked and flagged in the editable brief; version conflicts are reported and the user can refresh. Pending interview suggestions can be approved (adding new deliverables, suggested title/summary) or dismissed. |

## 4. Create a New Request

1. Go to **New Request**.
2. Paste the client's original request (10–8000 characters) and, optionally, fill the intake context
   fields (projectType, budget, deadline, targetAudience, mainObjective, existingMaterials,
   additionalNotes) and a client label.
3. Click **Analyze Request**.

The backend validates the input, runs the developer analysis, enforces strict evidence grounding
(every confirmed/unclear item must cite an exact source quote or clause index; unclear items must state
the ambiguity; missing items must state a reason), stores the brief, and the workspace opens on the
**Final Requirements Report** tab.

## 5. Freelancer Clarification Questions

The analysis produces prioritised clarification questions (high/medium/low) that target unclear
findings, missing findings, or intake-context fields. The freelancer can submit answers via
`POST /api/briefs/:id/clarifications` (answers must reference existing, unanswered question ids; 1–12
answers per call). Each accepted answer is processed to produce clarified facts (with ambiguity
explanations when a fact is unclear) and adaptive follow-up questions; the editable brief can gain new
deliverables sourced from clarified facts.

Answers are recorded in the workspace **Clarifications** tab. Each question shows its priority, round,
why it needs clarification, and either an answer field or the stored client answer. Submitting answers
refreshes the report, open-question count, clarified-facts list and any new follow-up questions. Answers
are append-only: a recorded answer cannot be edited, so a correction needs a new follow-up question.

Vague wording is surfaced explicitly. Terms such as "modern", "simple" and "ASAP" are flagged by a
configurable rule set, with the exact sentence preserved as evidence and a suggested question. The rule
does not guess the meaning; the client's answer resolves the finding.

## 6. Client Interview

1. In the workspace, open the **Client Interview & Transcript** tab.
2. Create a client interview link: the backend generates a session with a first question, an
   unguessable interview token, and returns a relative URL like `/interview/<token>`. Copy the link.
3. The client can open the link directly in a browser; no login is required.
4. The client sees one question at a time, with a plain-language explanation and the conversation
   history; after answering, the next question (or the completion screen) is shown.
5. The client answers via `POST /api/interview/:token/answer`; answers are limited to 1500 characters
   and are idempotent (replaying the same idempotency key returns the stored response).

Session states: `pending` -> `in_progress` (after the first answer) -> `completed` (AI complete with
no unresolved items) or `needs_freelancer_review` (unresolved items remain, or max turns reached).
Only open (pending/in_progress, unexpired) sessions expose the link; regeneration replaces the open
session.

## 7. Review the Final Report

After the interview, the **Final Requirements Report** tab shows:

- Confirmed requirements (with evidence provenance).
- Unclear items (with ambiguity) and missing items (with reasons).
- Open questions (unresolved items) with impact levels.
- AI recommendations (from the interview evaluation) and additional insights.
- Pending interview suggestions (suggested title, summary, new deliverables) with approve/dismiss.

If the interview finished with unresolved items, the session status is
`needs_freelancer_review`; the freelancer must resolve them (via clarification questions and/or
interview answers) before the project can be marked `completed`.

## 8. Edit the Brief

Use the **Editable Brief & Checklist** tab to change the title, summary, and the deliverables
checklist (completion status per deliverable). Deliverable sources are validated: each deliverable
must reference a real confirmed fact, a clarified fact, or a persisted AI recommendation.

## 9. Mark the Project Reviewed and Set the Outcome

- **Mark Reviewed** records `briefReviewedAt`.
- The project outcome can be set to **Converted to Client** or **Rejected**. Rejections require a
  rejection reason (`budget_disagreement`, `timeline_disagreement`, `chose_another_provider`,
  `requirements_unsuitable`, `stopped_responding`, `other`) and optionally a note.

## 10. History and Dashboard

- The **History** drawer lists saved briefs (workspace-scoped).
- The **Dashboard** shows workspace-level metrics: overview counters, conversion funnel, rejection
  breakdown, and the per-project pipeline list with stage chips.

## 11. Common Scenarios

| Situation | What happens |
| --- | --- |
| Client opens an expired link | `GET /api/interview/:token` returns `410 INTERVIEW_EXPIRED`; the link cannot be reused. |
| Link is revoked (new link created) | `410 INTERVIEW_REVOKED`. |
| Client answers after the session finished | `409 INTERVIEW_ALREADY_FINISHED`. |
| Two edits to the same brief | The second edit needs the current `expectedVersion`; otherwise `409 BRIEF_VERSION_CONFLICT`. |
| Answer version changed | `409 INTERVIEW_VERSION_CONFLICT`; reload and retry. |
| Rejecting a suggestion key that is not pending | `400 INVALID_SUGGESTION_KEY`. |
| Workspace endpoints without a session | `401 AUTH_REQUIRED`; with an invalid/expired one, `401 INVALID_SESSION` and the app returns to sign-in. |
| Signing in with a wrong password | `401 INVALID_CREDENTIALS`; the message stays on the form. |
| Signing up with an existing email | `409 EMAIL_TAKEN`. |

## 12. Known UI Limitations

- Vague-term detection is rule-based and conservative. It flags explicit wording but cannot infer what
  a client meant by an unlisted adjective; the client still has to clarify.
- Clarification answers are append-only; a submitted answer cannot be edited.
- Nested dialogs now share one focus scope (only the topmost traps keys), but there is no automated
  visual-regression suite.
- The interface was rendered and checked in a browser at 1440×900, 834×1112 and 390×844 (sign-in,
  sign-up, dashboard, intake, report, clarifications, interview management, evidence, editable brief,
  history and the client interview). Very narrow or unusually short viewports were not separately
  audited.
- Sign-in requires `AUTH_JWT_SECRET` on the backend (for JWT session verification); without it the
  API returns `503 AUTH_NOT_CONFIGURED` and the sign-in screen reports that authentication is
  unavailable.
