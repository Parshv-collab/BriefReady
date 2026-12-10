/**
 * TEMPORARY local preview server for screenshot capture.
 * Uses the real Express app with an in-memory repository and a deterministic
 * auth service. Not part of the product; deleted after screenshots.
 */
import crypto from 'node:crypto';
import { createApp } from '../../backend/src/app.js';
import { createTestAuthService } from '../../backend/tests/helpers/testAuth.js';
import { hashInterviewToken } from '../../backend/src/utils/interviewToken.js';

const now = Date.now();
const iso = (offsetDays = 0) => new Date(now + offsetDays * 86400000).toISOString();

const DEMO_USER_EMAIL = 'parshv@orbit.studio';
const DEMO_PASSWORD = 'briefready-demo';

const authService = createTestAuthService();

function makeBrief(overrides) {
  return {
    version: 1,
    clientLabel: null,
    createdAt: iso(-3),
    updatedAt: iso(-1),
    originalRequest: '',
    intakeContext: {},
    findings: { confirmed: [], unclear: [], missing: [] },
    clarificationQuestions: [],
    clarificationAnswers: [],
    clarifiedFacts: [],
    followUpQuestions: [],
    editableBrief: { title: 'Untitled', summary: '', deliverables: [], manualEdits: { title: false, summary: false } },
    outcomeNotes: null,
    outcomeVerifiedAt: null,
    outcomeStatus: null,
    rejectionReason: null,
    rejectionNote: null,
    briefReviewedAt: null,
    developerInteractionId: null,
    developerHistory: [],
    ...overrides,
  };
}

const briefs = [
  makeBrief({
    id: crypto.randomUUID(),
    clientLabel: 'Northside Dental',
    createdAt: iso(-12),
    updatedAt: iso(-2),
    version: 4,
    originalRequest:
      'We need a patient portal for our dental clinic. Patients should be able to book cleanings and view invoices. We also want reminders before appointments. Please make it simple to use.',
    intakeContext: {
      projectType: 'Web application',
      budget: '$18,000',
      deadline: 'March 2027',
      targetAudience: 'Clinic patients and front-desk staff',
      mainObjective: 'Reduce phone bookings and no-shows',
      existingMaterials: 'Brand guide, current WordPress site',
      additionalNotes: null,
    },
    findings: {
      confirmed: [
        { id: 'f-1', statement: 'Patients can book cleanings online.', sourceQuote: 'book cleanings' },
        { id: 'f-2', statement: 'Patients can view their invoices.', sourceQuote: 'view invoices' },
        { id: 'f-3', statement: 'The clinic wants appointment reminders.', sourceQuote: 'reminders before appointments' },
      ],
      unclear: [
        {
          id: 'f-4',
          statement: 'The reminder channel is not specified.',
          ambiguity: 'Email, SMS, or in-app reminder is not stated.',
          sourceQuote: 'reminders before appointments',
        },
        {
          id: 'f-5',
          statement: 'The sign-in method is not specified.',
          ambiguity: 'Password, magic link, or clinic-issued code is not stated.',
          sourceQuote: 'simple to use',
        },
      ],
      missing: [
        { id: 'f-6', topic: 'Payment handling', reason: 'No payment processor or invoice source is specified.' },
      ],
    },
    clarificationQuestions: [
      {
        id: 'q-1',
        priority: 'high',
        question: 'How should appointment reminders reach patients?',
        rationale: 'Determines which messaging integration is required.',
        target: { kind: 'unclear', index: 0 },
      },
    ],
    clarificationAnswers: [
      { id: 'a-1', questionId: 'q-1', answer: 'Email reminders, sent 24 hours before the appointment.' },
    ],
    clarifiedFacts: [
      {
        id: 'cf-1',
        answerId: 'a-1',
        statement: 'Reminders are sent by email 24 hours before the appointment.',
        status: 'confirmed',
      },
    ],
    editableBrief: {
      title: 'Northside Dental Patient Portal',
      summary:
        'A patient-facing web portal for Northside Dental where patients book cleanings, view invoices, and receive email reminders 24 hours before their appointment. Front-desk staff manage the schedule from the existing practice system.',
      deliverables: [
        {
          id: 'd-1',
          title: 'Patient booking flow for cleanings',
          requirementStatus: 'confirmed',
          completionStatus: 'completed',
          sourceType: 'original_request',
          sourceId: 'f-1',
          notes: 'Includes appointment type, time slot, and confirmation screen.',
        },
        {
          id: 'd-2',
          title: 'Invoice history with PDF download',
          requirementStatus: 'confirmed',
          completionStatus: 'in_progress',
          sourceType: 'original_request',
          sourceId: 'f-2',
          notes: 'Read-only view of issued invoices.',
        },
        {
          id: 'd-3',
          title: 'Email appointment reminders',
          requirementStatus: 'confirmed',
          completionStatus: 'not_started',
          sourceType: 'client_clarification',
          sourceId: 'cf-1',
          notes: '24 hours before the appointment.',
        },
      ],
      manualEdits: { title: true, summary: true },
    },
    briefReviewedAt: iso(-2),
    outcomeStatus: 'converted',
    outcomeNotes: 'Kickoff held on Monday. Deposit invoice sent.',
    outcomeVerifiedAt: iso(-1),
  }),
  makeBrief({
    id: crypto.randomUUID(),
    clientLabel: 'Harbour Physio',
    createdAt: iso(-6),
    updatedAt: iso(-1),
    version: 2,
    originalRequest:
      'We run three physiotherapy clinics and need a booking site where patients can choose a clinic, see available slots with our physios, and pay a deposit online. We would like it to match our current branding.',
    intakeContext: {
      projectType: 'Booking website',
      budget: '$12,000',
      deadline: 'June 2027',
      targetAudience: 'New and returning physiotherapy patients',
      mainObjective: 'Fill unused appointment slots',
      existingMaterials: null,
      additionalNotes: null,
    },
    findings: {
      confirmed: [
        {
          id: 'f-1',
          statement: 'Patients choose a clinic location before booking.',
          sourceQuote: 'choose a clinic',
        },
        {
          id: 'f-2',
          statement: 'Patients choose from available slots with each physio.',
          sourceQuote: 'see available slots with our physios',
        },
        {
          id: 'f-3',
          statement: 'A deposit is collected online at booking time.',
          sourceQuote: 'pay a deposit online',
        },
      ],
      unclear: [
        {
          id: 'f-4',
          statement: 'The deposit amount and refund policy are not specified.',
          ambiguity: 'No amount, currency, or cancellation policy is stated.',
          sourceQuote: 'pay a deposit online',
        },
        {
          id: 'f-5',
          statement: 'The calendar source is not specified.',
          ambiguity: 'Existing practice software is not named.',
          sourceQuote: 'see available slots',
        },
      ],
      missing: [
        { id: 'f-6', topic: 'Cancellation handling', reason: 'No cancellation or reschedule flow is described.' },
      ],
    },
    editableBrief: {
      title: 'Harbour Physio Clinic Booking',
      summary:
        'A booking website for three Harbour Physio clinics. Patients pick a clinic, choose an available slot with a specific physiotherapist, and pay a deposit online. Remaining deposit and cancellation rules need client confirmation.',
      deliverables: [
        {
          id: 'd-1',
          title: 'Clinic and physiotherapist selection',
          requirementStatus: 'confirmed',
          completionStatus: 'not_started',
          sourceType: 'original_request',
          sourceId: 'f-1',
          notes: '',
        },
        {
          id: 'd-2',
          title: 'Availability-aware booking calendar',
          requirementStatus: 'confirmed',
          completionStatus: 'not_started',
          sourceType: 'original_request',
          sourceId: 'f-2',
          notes: 'Depends on the practice management integration.',
        },
      ],
      manualEdits: { title: false, summary: false },
    },
  }),
  makeBrief({
    id: crypto.randomUUID(),
    clientLabel: 'Fieldnote Studio',
    createdAt: iso(-4),
    updatedAt: iso(-2),
    version: 3,
    originalRequest:
      'Build an internal inventory dashboard for our warehouse team to track stock levels and get reorder alerts. It should be fast and easy for staff to use every day.',
    intakeContext: {
      projectType: 'Internal dashboard',
      budget: '$9,500',
      deadline: 'April 2027',
      targetAudience: 'Warehouse staff',
      mainObjective: 'Avoid stockouts',
      existingMaterials: null,
      additionalNotes: null,
    },
    findings: {
      confirmed: [
        { id: 'f-1', statement: 'Staff can track stock levels per item.', sourceQuote: 'track stock levels' },
        { id: 'f-2', statement: 'The team receives reorder alerts.', sourceQuote: 'get reorder alerts' },
      ],
      unclear: [],
      missing: [{ id: 'f-3', topic: 'Data source', reason: 'No existing inventory system is specified.' }],
    },
    editableBrief: {
      title: 'Warehouse Inventory Dashboard',
      summary:
        'An internal dashboard showing current stock per item with reorder alerts for the warehouse team.',
      deliverables: [
        {
          id: 'd-1',
          title: 'Stock level table with search',
          requirementStatus: 'confirmed',
          completionStatus: 'not_started',
          sourceType: 'original_request',
          sourceId: 'f-1',
          notes: '',
        },
        {
          id: 'd-2',
          title: 'Reorder alert list',
          requirementStatus: 'confirmed',
          completionStatus: 'not_started',
          sourceType: 'original_request',
          sourceId: 'f-2',
          notes: '',
        },
      ],
      manualEdits: { title: false, summary: false },
    },
  }),
  makeBrief({
    id: crypto.randomUUID(),
    clientLabel: 'Lantern Bakery',
    createdAt: iso(-18),
    updatedAt: iso(-15),
    version: 2,
    originalRequest:
      'I need an online ordering website for my bakery with a menu, pickup time selection, and card payments.',
    intakeContext: {},
    findings: {
      confirmed: [{ id: 'f-1', statement: 'Customers order online for pickup.', sourceQuote: 'online ordering website' }],
      unclear: [],
      missing: [],
    },
    editableBrief: {
      title: 'Lantern Bakery Online Orders',
      summary: 'Online ordering with pickup time selection and card payment.',
      deliverables: [
        {
          id: 'd-1',
          title: 'Menu and order builder',
          requirementStatus: 'confirmed',
          completionStatus: 'not_started',
          sourceType: 'original_request',
          sourceId: 'f-1',
          notes: '',
        },
      ],
      manualEdits: { title: false, summary: false },
    },
    outcomeStatus: 'rejected',
    rejectionReason: 'budget_disagreement',
    rejectionNote: 'Client paused the project; budget was below the scope.',
    outcomeVerifiedAt: iso(-15),
  }),
];

const sessions = [];
let clientToken = null;

function seedSession(brief, overrides) {
  const session = {
    id: crypto.randomUUID(),
    briefId: brief.id,
    status: 'pending',
    currentQuestion: {
      id: crypto.randomUUID(),
      turnNumber: 1,
      question: 'Which reminder channel should patients actually receive?',
      plainExplanation: 'For example email, text message, or a notification inside the portal.',
      priority: 'high',
      targetSummary: 'Reminder delivery channel',
    },
    turns: [],
    report: null,
    lastSubmission: null,
    version: 1,
    maxTurns: 25,
    expiresAt: iso(14),
    firstOpenedAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: iso(-2),
    updatedAt: iso(-2),
    clientInteractionId: null,
    handoverContext: null,
    conversationMessages: [],
    interactionCreatedAt: null,
    interactionRecoveredCount: 0,
    ...overrides,
  };
  sessions.push({ session, tokenHash: null });
  return session;
}

const completedSession = seedSession(briefs[0], {
  status: 'completed',
  currentQuestion: null,
  version: 8,
  startedAt: iso(-6),
  completedAt: iso(-2),
  firstOpenedAt: iso(-6),
  turns: [
    {
      id: 't-1',
      turnNumber: 1,
      question: 'How should appointment reminders reach patients?',
      answer: 'Email is best. Send it the day before the appointment so people have time to reschedule.',
      answerAssessment: 'clear',
      extractedFacts: [
        {
          id: 'tf-1',
          statement: 'Reminders go by email 24 hours before the appointment.',
          evidenceQuote: 'Send it the day before',
          status: 'confirmed',
        },
      ],
    },
    {
      id: 't-2',
      turnNumber: 2,
      question: 'When a patient needs to change an appointment, should they reschedule themselves?',
      answer: 'Yes, let them move the appointment up to 12 hours before. After that they should call the clinic.',
      answerAssessment: 'clear',
      extractedFacts: [
        {
          id: 'tf-2',
          statement: 'Patients can reschedule online up to 12 hours before the appointment.',
          evidenceQuote: 'move the appointment up to 12 hours before',
          status: 'confirmed',
        },
      ],
    },
    {
      id: 't-3',
      turnNumber: 3,
      question: 'How should patients sign in to see their invoices?',
      answer: 'A one-time code to their email is easiest. We do not want another password for patients to forget.',
      answerAssessment: 'clear',
      extractedFacts: [
        {
          id: 'tf-3',
          statement: 'Patients sign in with a one-time email code.',
          evidenceQuote: 'one-time code to their email',
          status: 'confirmed',
        },
      ],
    },
  ],
  report: {
    confirmedFromInterview: [
      {
        id: 'r-1',
        statement: 'Reminders are sent by email 24 hours before the appointment.',
        evidenceQuote: 'Send it the day before',
        turnNumber: 1,
        status: 'confirmed',
      },
      {
        id: 'r-2',
        statement: 'Patients can reschedule online up to 12 hours before the appointment.',
        evidenceQuote: 'move the appointment up to 12 hours before',
        turnNumber: 2,
        status: 'confirmed',
      },
      {
        id: 'r-3',
        statement: 'Patients sign in with a one-time email code.',
        evidenceQuote: 'one-time code to their email',
        turnNumber: 3,
        status: 'confirmed',
      },
    ],
    stillUnresolved: [
      'Which payment provider processes invoice payments?',
      'Should cancelled appointments trigger an automatic refund?',
    ],
    unresolvedItems: [
      { topic: 'Payment provider', detail: 'No provider or merchant account is named.', status: 'awaiting_client_clarification', impact: 'high' },
      { topic: 'Refund handling for cancellations', detail: 'Cancellation policy is not defined.', status: 'awaiting_client_clarification', impact: 'medium' },
    ],
    aiRecommendations: [
      {
        id: 'rec-1',
        category: 'Payments',
        recommendation: 'Start with a hosted checkout (Stripe Checkout) and a single invoice PDF, then add saved cards later.',
        rationale: 'Minimises PCI scope for a small clinic while leaving room to grow.',
        status: 'proposed',
        priority: 'high',
      },
      {
        id: 'rec-2',
        category: 'Rescheduling',
        recommendation: 'Release the cancelled slot immediately and notify the waitlist by email.',
        rationale: 'Matches how the front desk already fills last-minute gaps.',
        status: 'proposed',
        priority: 'medium',
      },
    ],
    pendingBriefSuggestions: {
      title: 'Northside Dental Patient Portal & Reminders',
      summary:
        'Patient portal with online cleaning bookings, invoice history, one-time email codes, self-service rescheduling up to 12 hours before an appointment, and email reminders the day before.',
      deliverables: [
        {
          id: 'pd-1',
          title: 'Self-service rescheduling (up to 12h before)',
          notes: 'Confirmed in interview turn 2.',
          sourceFactId: 'r-2',
        },
      ],
    },
    rejectedSuggestionKeys: [],
    additionalInsights: {
      peakBookingTimes: 'Front desk reports most bookings arrive Monday morning',
      integrationRisk: 'Practice management system vendor must expose an availability API',
      accessibility: 'Older patients need larger text and a single-column layout',
    },
    suggestedTitle: 'Northside Dental Patient Portal & Reminders',
    suggestedSummary:
      'Patient portal with online cleaning bookings, invoice history, one-time email codes, and email reminders.',
  },
});
sessions.find((e) => e.session.id === completedSession.id).tokenHash =
  hashInterviewToken('demo-completed-token');

seedSession(briefs[1], {
  status: 'pending',
  report: null,
  expiresAt: iso(14),
  firstOpenedAt: null,
});
seedSession(briefs[2], {
  status: 'needs_freelancer_review',
  currentQuestion: null,
  version: 4,
  startedAt: iso(-3),
  completedAt: iso(-2),
  firstOpenedAt: iso(-3),
  turns: [
    {
      id: 't-1',
      turnNumber: 1,
      question: 'Where does the stock data currently live?',
      answer: 'Mostly in spreadsheets on the supervisor laptop. We also use a paper list for incoming deliveries.',
      answerAssessment: 'vague',
      extractedFacts: [
        {
          id: 'tf-1',
          statement: 'Stock data is stored in spreadsheets and on paper.',
          evidenceQuote: 'spreadsheets on the supervisor laptop',
          status: 'unclear',
          ambiguity: 'No authoritative data source or migration path is specified.',
        },
      ],
    },
  ],
  report: {
    confirmedFromInterview: [],
    stillUnresolved: ['Choose the authoritative stock data source before building the dashboard.'],
    unresolvedItems: [
      { topic: 'Stock data source', detail: 'Spreadsheets and paper lists only.', status: 'critical_blocker', impact: 'high' },
    ],
    aiRecommendations: [],
    pendingBriefSuggestions: null,
    rejectedSuggestionKeys: [],
    additionalInsights: {},
  },
});

const seededClientSession = seedSession(briefs[1], {
  status: 'in_progress',
  currentQuestion: {
    id: 'cq-2',
    turnNumber: 2,
    question: 'When a patient pays a deposit, how much should it be and when is it refundable?',
    plainExplanation: 'For example a fixed amount per appointment, refundable up to 24 hours before the visit.',
    priority: 'high',
    targetSummary: 'Deposit amount and refund policy',
  },
  turns: [
    {
      id: 'ct-1',
      turnNumber: 1,
      question: 'Which clinic should a patient choose first — and can they see all three?',
      answer: 'Let them pick the clinic first, then show only the physios at that clinic.',
    },
  ],
  startedAt: iso(-1),
  firstOpenedAt: iso(-1),
  version: 2,
  expiresAt: iso(21),
});
clientToken = 'demo-client-interview-token-abc123xyz';
sessions.find((e) => e.session.id === seededClientSession.id).tokenHash =
  hashInterviewToken(clientToken);

// ---------------------------------------------------------------------------
// In-memory repository (newest-first sessions, owner scoped)
// ---------------------------------------------------------------------------
const owners = new Map(); // briefId -> ownerId
let demoOwnerId = null;

function clone(value) {
  return structuredClone(value);
}

const repository = {
  async createBrief(brief, ownerId) {
    briefs.push(clone(brief));
    owners.set(brief.id, ownerId);
    return clone(brief);
  },
  async listBriefsByOwner(ownerId) {
    return briefs
      .filter((b) => owners.get(b.id) === ownerId)
      .map((b) => ({
        id: b.id,
        clientLabel: b.clientLabel,
        title: b.editableBrief?.title,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
        outcomeVerifiedAt: b.outcomeVerifiedAt,
      }));
  },
  async getBriefById(id, ownerId) {
    const brief = briefs.find((b) => b.id === id);
    if (!brief) return null;
    return owners.get(id) === ownerId ? clone(brief) : null;
  },
  async updateEditableBrief(id, ownerId, expectedVersion, updates) {
    const brief = await this.getBriefById(id, ownerId);
    if (!brief || brief.version !== expectedVersion) return { conflict: true, brief: null };
    const index = briefs.findIndex((b) => b.id === id);
    const next = { ...briefs[index] };
    if (updates.editableBrief !== undefined) next.editableBrief = updates.editableBrief;
    if (updates.clientLabel !== undefined) next.clientLabel = updates.clientLabel;
    if (updates.outcomeNotes !== undefined) next.outcomeNotes = updates.outcomeNotes;
    if (updates.outcomeVerifiedAt !== undefined) next.outcomeVerifiedAt = updates.outcomeVerifiedAt;
    if (updates.outcomeStatus !== undefined) next.outcomeStatus = updates.outcomeStatus;
    if (updates.rejectionReason !== undefined) next.rejectionReason = updates.rejectionReason;
    if (updates.rejectionNote !== undefined) next.rejectionNote = updates.rejectionNote;
    if (updates.briefReviewedAt !== undefined) next.briefReviewedAt = updates.briefReviewedAt;
    next.version += 1;
    next.updatedAt = updates.updatedAt ?? new Date().toISOString();
    briefs[index] = next;
    return { conflict: false, brief: clone(next) };
  },
  async saveClarificationUpdate(id, ownerId, expectedVersion) {
    return this.updateEditableBrief(id, ownerId, expectedVersion, {});
  },
  async getDashboardRecords(ownerId) {
    const owned = briefs.filter((b) => owners.get(b.id) === ownerId);
    const ids = new Set(owned.map((b) => b.id));
    return {
      briefs: owned.map(clone),
      sessions: sessions
        .filter((entry) => ids.has(entry.session.briefId))
        .map((entry) => clone(entry.session))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    };
  },
  async closeOpenInterviewSessions(briefId) {
    for (const entry of sessions) {
      if (
        entry.session.briefId === briefId &&
        ['pending', 'in_progress'].includes(entry.session.status)
      ) {
        entry.session.status = 'closed';
      }
    }
  },
  async createInterviewSession(session, tokenHash) {
    sessions.push({ session: clone(session), tokenHash });
    return clone(session);
  },
  async getLatestInterviewSessionByBriefId(briefId) {
    const matches = sessions.filter((e) => e.session.briefId === briefId);
    return matches.length ? clone(matches[matches.length - 1].session) : null;
  },
  async listInterviewSessionsByBriefId(briefId) {
    return sessions.filter((e) => e.session.briefId === briefId).map((e) => clone(e.session));
  },
  async getInterviewSessionByTokenHash(tokenHash) {
    const entry = sessions.find((e) => e.tokenHash === tokenHash);
    return entry ? clone(entry.session) : null;
  },
  async getPublicBriefContext(briefId) {
    const brief = briefs.find((b) => b.id === briefId);
    if (!brief) return null;
    return {
      id: brief.id,
      originalRequest: brief.originalRequest,
      intakeContext: brief.intakeContext,
      findings: brief.findings,
      clarificationQuestions: brief.clarificationQuestions,
      editableBrief: brief.editableBrief,
      clarifiedFacts: brief.clarifiedFacts,
      developerHistory: [],
      projectTitle: brief.editableBrief?.title ?? 'Project Brief',
    };
  },
  async updateInterviewSession(id, expectedVersion, updates) {
    const entry = sessions.find((e) => e.session.id === id);
    if (!entry || entry.session.version !== expectedVersion) return { conflict: true, session: null };
    entry.session = { ...entry.session, ...updates, version: expectedVersion + 1 };
    return { conflict: false, session: clone(entry.session) };
  },
  async updateInterviewReport(id, expectedVersion, report) {
    const entry = sessions.find((e) => e.session.id === id);
    if (!entry || entry.session.version !== expectedVersion) return { conflict: true, session: null };
    entry.session = { ...entry.session, report, version: expectedVersion + 1 };
    return { conflict: false, session: clone(entry.session) };
  },
  async markInterviewOpened() {},
};

const analyzeStub = async () =>
  JSON.stringify({
    findings: {
      confirmed: [
        { statement: 'The client wants a project portal.', sourceQuote: 'portal' },
      ],
      unclear: [],
      missing: [{ topic: 'Timeline', reason: 'No deadline was given.' }],
    },
    clarificationQuestions: [],
    editableBrief: {
      title: 'New Client Portal',
      summary: 'A portal for the client.',
      deliverables: [{ title: 'Core portal', sourceConfirmedIndex: 0, notes: '' }],
    },
  });

const app = createApp({
  repository,
  authService,
  analyzeWithAI: analyzeStub,
  processClarificationsWithAI: async () => '{}',
  startInterviewWithAI: async () =>
    JSON.stringify({
      question: 'What is the single most important outcome for this project?',
      plainExplanation: 'One sentence is enough.',
      priority: 'high',
      targetSummary: 'Primary outcome',
    }),
  evaluateInterviewTurnWithAI: async () =>
    JSON.stringify({
      extractedFacts: [{ statement: 'Clinics want fewer no-shows.', evidenceQuote: 'fewer no-shows', status: 'confirmed' }],
      answerAssessment: 'clear',
      assessmentNote: 'Clear.',
      decision: 'ask_next',
      nextQuestion: {
        question: 'Which reminder channel works best for your patients?',
        plainExplanation: 'Email or SMS.',
        priority: 'medium',
        targetSummary: 'Reminder channel',
      },
      reportSummary: {
        stillUnresolved: [],
        suggestedTitle: 'Harbour Physio Booking',
        suggestedSummary: 'Booking site for clinics.',
        suggestedDeliverables: [],
      },
    }),
});

const signup = await authService.signUp({ email: DEMO_USER_EMAIL, password: DEMO_PASSWORD });
demoOwnerId = signup.user.id;
for (const brief of briefs) owners.set(brief.id, demoOwnerId);
console.log('DEMO_USER_ID=' + demoOwnerId);

app.listen(3001, () => {
  console.log('PREVIEW_READY');
  console.log('DEMO_EMAIL=' + DEMO_USER_EMAIL);
  console.log('CLIENT_TOKEN=' + clientToken);
});
