import { createClient } from '@supabase/supabase-js';

let cachedClient = null;

/**
 * Returns a backend-only Supabase client configured with the service role key.
 * Throws a structured error if credentials are not configured.
 */
export function getSupabaseAdminClient() {
  if (cachedClient) return cachedClient;

  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey || url.startsWith('your_') || serviceRoleKey.startsWith('your_')) {
    const err = new Error('Supabase credentials are not configured on the server.');
    err.code = 'DB_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }

  cachedClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return cachedClient;
}

/**
 * Maps a database row to the public API brief shape (never exposing the owner user id).
 */
function mapRowToBrief(row) {
  return {
    id: row.id,
    version: row.version ?? 1,
    clientLabel: row.client_label ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    originalRequest: row.original_request,
    intakeContext: row.intake_context,
    findings: row.findings,
    clarificationQuestions: row.clarification_questions ?? [],
    clarificationAnswers: row.clarification_answers ?? [],
    clarifiedFacts: row.clarified_facts ?? [],
    followUpQuestions: row.follow_up_questions ?? [],
    editableBrief: row.editable_brief,
    outcomeNotes: row.outcome_notes ?? null,
    outcomeVerifiedAt: row.outcome_verified_at ?? null,
    outcomeStatus: row.outcome_status ?? null,
    rejectionReason: row.rejection_reason ?? null,
    rejectionNote: row.rejection_note ?? null,
    briefReviewedAt: row.brief_reviewed_at ?? null,
    developerInteractionId: row.developer_interaction_id ?? null,
    developerHistory: row.developer_history ?? [],
  };
}

function mapRowToInterviewSession(row) {
  return {
    id: row.id,
    briefId: row.brief_id,
    status: row.status,
    currentQuestion: row.current_question ?? null,
    turns: row.turns ?? [],
    report: row.report ?? null,
    lastSubmission: row.last_submission ?? null,
    version: row.version ?? 1,
    maxTurns: row.max_turns ?? 12,
    expiresAt: row.expires_at,
    firstOpenedAt: row.first_opened_at ?? null,
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clientInteractionId: row.client_interaction_id ?? null,
    handoverContext: row.handover_context ?? null,
    conversationMessages: row.conversation_messages ?? [],
    interactionCreatedAt: row.interaction_created_at ?? null,
    interactionRecoveredCount: row.interaction_recovered_count ?? 0,
  };
}

/**
 * Supabase-backed repository for briefs, scoped strictly by the authenticated owner user id.
 */
export function createSupabaseBriefRepository(clientProvider = getSupabaseAdminClient) {
  return {
    async createBrief(brief, ownerId) {
      if (!ownerId) {
        // Fail closed: a brief must never be written without a verified owner.
        const err = new Error('Cannot persist a brief without an authenticated owner.');
        err.code = 'OWNER_REQUIRED';
        err.statusCode = 500;
        throw err;
      }
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .insert({
          id: brief.id,
          version: brief.version ?? 1,
          owner_user_id: ownerId,
          client_label: brief.clientLabel,
          original_request: brief.originalRequest,
          intake_context: brief.intakeContext,
          findings: brief.findings,
          clarification_questions: brief.clarificationQuestions,
          clarification_answers: brief.clarificationAnswers,
          clarified_facts: brief.clarifiedFacts,
          follow_up_questions: brief.followUpQuestions,
          editable_brief: brief.editableBrief,
          outcome_notes: brief.outcomeNotes,
          outcome_verified_at: brief.outcomeVerifiedAt,
          developer_interaction_id: brief.developerInteractionId ?? null,
          developer_history: brief.developerHistory ?? [],
          created_at: brief.createdAt,
          updated_at: brief.updatedAt,
        })
        .select('*')
        .single();

      if (error) {
        console.error('[Supabase] createBrief failed:', error.code ?? error.message);
        const err = new Error('Failed to persist brief.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return mapRowToBrief(data);
    },

    async listBriefsByOwner(ownerId) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .select('id, client_label, editable_brief, created_at, updated_at, outcome_verified_at')
        .eq('owner_user_id', ownerId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        console.error('[Supabase] listBriefsByOwner failed:', error.code ?? error.message);
        const err = new Error('Failed to list briefs.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return (data || []).map((row) => ({
        id: row.id,
        clientLabel: row.client_label ?? null,
        title: row.editable_brief?.title ?? 'Untitled Brief',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        outcomeVerifiedAt: row.outcome_verified_at ?? null,
      }));
    },

    async getBriefById(id, ownerId) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .select('*')
        .eq('id', id)
        .eq('owner_user_id', ownerId)
        .maybeSingle();

      if (error) {
        console.error('[Supabase] getBriefById failed:', error.code ?? error.message);
        const err = new Error('Failed to fetch brief.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return data ? mapRowToBrief(data) : null;
    },

    async updateEditableBrief(id, ownerId, expectedVersion, updates) {
      const supabase = clientProvider();
      const payload = {
        version: expectedVersion + 1,
        updated_at: updates.updatedAt,
      };
      if (updates.editableBrief !== undefined) payload.editable_brief = updates.editableBrief;
      if (updates.clientLabel !== undefined) payload.client_label = updates.clientLabel;
      if (updates.outcomeNotes !== undefined) payload.outcome_notes = updates.outcomeNotes;
      if (updates.outcomeVerifiedAt !== undefined) {
        payload.outcome_verified_at = updates.outcomeVerifiedAt;
      }
      if (updates.outcomeStatus !== undefined) {
        payload.outcome_status = updates.outcomeStatus;
      }
      if (updates.rejectionReason !== undefined) {
        payload.rejection_reason = updates.rejectionReason;
      }
      if (updates.rejectionNote !== undefined) {
        payload.rejection_note = updates.rejectionNote;
      }
      if (updates.briefReviewedAt !== undefined) {
        payload.brief_reviewed_at = updates.briefReviewedAt;
      }

      const { data, error } = await supabase
        .from('briefs')
        .update(payload)
        .eq('id', id)
        .eq('owner_user_id', ownerId)
        .eq('version', expectedVersion)
        .select('*')
        .maybeSingle();

      if (error) {
        console.error('[Supabase] updateEditableBrief failed:', error.code ?? error.message);
        const err = new Error('Failed to update brief.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }

      if (!data) {
        return { conflict: true, brief: null };
      }

      return { conflict: false, brief: mapRowToBrief(data) };
    },

    async saveClarificationUpdate(id, ownerId, expectedVersion, updates) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .update({
          version: expectedVersion + 1,
          clarification_answers: updates.clarificationAnswers,
          clarified_facts: updates.clarifiedFacts,
          follow_up_questions: updates.followUpQuestions,
          editable_brief: updates.editableBrief,
          updated_at: updates.updatedAt,
        })
        .eq('id', id)
        .eq('owner_user_id', ownerId)
        .eq('version', expectedVersion)
        .select('*')
        .maybeSingle();

      if (error) {
        console.error('[Supabase] saveClarificationUpdate failed:', error.code ?? error.message);
        const err = new Error('Failed to save clarification update.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }

      if (!data) {
        return { conflict: true, brief: null };
      }

      return { conflict: false, brief: mapRowToBrief(data) };
    },

    async closeOpenInterviewSessions(briefId) {
      const supabase = clientProvider();
      const { error } = await supabase
        .from('interview_sessions')
        .update({
          status: 'closed',
          current_question: null,
          updated_at: new Date().toISOString(),
        })
        .eq('brief_id', briefId)
        .in('status', ['pending', 'in_progress']);

      if (error) {
        console.error('[Supabase] closeOpenInterviewSessions failed:', error.code ?? error.message);
        const err = new Error('Failed to close previous interview sessions.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }
    },

    async createInterviewSession(session, tokenHash) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('interview_sessions')
        .insert({
          id: session.id,
          brief_id: session.briefId,
          interview_token_hash: tokenHash,
          status: session.status,
          current_question: session.currentQuestion,
          turns: session.turns,
          report: session.report,
          last_submission: null,
          version: session.version,
          max_turns: session.maxTurns,
          expires_at: session.expiresAt,
          started_at: session.startedAt,
          completed_at: session.completedAt,
          created_at: session.createdAt,
          updated_at: session.updatedAt,
        })
        .select('*')
        .single();

      if (error) {
        console.error('[Supabase] createInterviewSession failed:', error.code ?? error.message);
        const err = new Error('Failed to create interview session.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return mapRowToInterviewSession(data);
    },

    async getLatestInterviewSessionByBriefId(briefId) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('interview_sessions')
        .select('*')
        .eq('brief_id', briefId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        console.error('[Supabase] getLatestInterviewSessionByBriefId failed:', error.code ?? error.message);
        const err = new Error('Failed to fetch interview session.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return data ? mapRowToInterviewSession(data) : null;
    },

    async listInterviewSessionsByBriefId(briefId) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('interview_sessions')
        .select('*')
        .eq('brief_id', briefId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('[Supabase] listInterviewSessionsByBriefId failed:', error.code ?? error.message);
        const err = new Error('Failed to fetch interview sessions.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return (data ?? []).map(mapRowToInterviewSession);
    },

    async getInterviewSessionByTokenHash(tokenHash) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('interview_sessions')
        .select('*')
        .eq('interview_token_hash', tokenHash)
        .maybeSingle();

      if (error) {
        console.error('[Supabase] getInterviewSessionByTokenHash failed:', error.code ?? error.message);
        const err = new Error('Failed to fetch interview session.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return data ? mapRowToInterviewSession(data) : null;
    },

    async getPublicBriefContext(briefId) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .select('id, original_request, intake_context, findings, clarification_questions, editable_brief, clarified_facts, developer_history')
        .eq('id', briefId)
        .maybeSingle();

      if (error) {
        console.error('[Supabase] getPublicBriefContext failed:', error.code ?? error.message);
        const err = new Error('Failed to fetch interview context.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return data
        ? {
            id: data.id,
            originalRequest: data.original_request,
            intakeContext: data.intake_context,
            findings: data.findings,
            clarificationQuestions: data.clarification_questions ?? [],
            editableBrief: data.editable_brief,
            clarifiedFacts: data.clarified_facts ?? [],
            developerHistory: data.developer_history ?? [],
            projectTitle: data.editable_brief?.title ?? 'Project Brief',
          }
        : null;
    },

    async updateInterviewSession(id, expectedVersion, updates) {
      const supabase = clientProvider();
      const payload = {
        version: expectedVersion + 1,
        status: updates.status,
        current_question: updates.currentQuestion,
        turns: updates.turns,
        report: updates.report,
        last_submission: updates.lastSubmission,
        started_at: updates.startedAt,
        completed_at: updates.completedAt,
        updated_at: updates.updatedAt,
        ...(updates.clientInteractionId !== undefined
          ? { client_interaction_id: updates.clientInteractionId }
          : {}),
        ...(updates.handoverContext !== undefined
          ? { handover_context: updates.handoverContext }
          : {}),
        ...(updates.conversationMessages !== undefined
          ? { conversation_messages: updates.conversationMessages }
          : {}),
        ...(updates.interactionCreatedAt !== undefined
          ? { interaction_created_at: updates.interactionCreatedAt }
          : {}),
        ...(updates.interactionRecoveredCount !== undefined
          ? { interaction_recovered_count: updates.interactionRecoveredCount }
          : {}),
      };

      const runUpdate = () =>
        supabase
          .from('interview_sessions')
          .update(payload)
          .eq('id', id)
          .eq('version', expectedVersion)
          .select('*')
          .maybeSingle();

      let { data, error } = await runUpdate();
      if (error && !error.code && /fetch failed|ECONNRESET|ETIMEDOUT|socket/i.test(`${error.message || ''} ${error.details || ''}`)) {
        await new Promise((r) => setTimeout(r, 150));
        ({ data, error } = await runUpdate());
      }

      if (error) {
        console.error(
          '[Supabase] updateInterviewSession failed:',
          error.code || error.message || error.details || 'unknown'
        );
        const err = new Error('Failed to update interview session.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }

      if (!data) {
        return { conflict: true, session: null };
      }

      return { conflict: false, session: mapRowToInterviewSession(data) };
    },

    async updateInterviewReport(id, expectedVersion, report) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('interview_sessions')
        .update({
          version: expectedVersion + 1,
          report,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('version', expectedVersion)
        .select('*')
        .maybeSingle();

      if (error) {
        console.error('[Supabase] updateInterviewReport failed:', error.code ?? error.message);
        const err = new Error('Failed to update interview report.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }

      if (!data) {
        return { conflict: true, session: null };
      }

      return { conflict: false, session: mapRowToInterviewSession(data) };
    },

    async markInterviewOpened(id, openedAt) {
      const supabase = clientProvider();
      await supabase
        .from('interview_sessions')
        .update({ first_opened_at: openedAt })
        .eq('id', id)
        .is('first_opened_at', null);
    },

    async getDashboardRecords(ownerId) {
      const supabase = clientProvider();
      const { data: briefRows, error: briefError } = await supabase
        .from('briefs')
        .select('*')
        .eq('owner_user_id', ownerId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (briefError) {
        console.error('[Supabase] getDashboardRecords briefs failed:', briefError.code ?? briefError.message);
        const err = new Error('Failed to load dashboard data.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      const briefs = (briefRows || []).map(mapRowToBrief);
      if (briefs.length === 0) {
        return { briefs: [], sessions: [] };
      }

      const briefIds = briefs.map((b) => b.id);
      const { data: sessionRows, error: sessionError } = await supabase
        .from('interview_sessions')
        .select('*')
        .in('brief_id', briefIds)
        .order('created_at', { ascending: false });

      if (sessionError) {
        console.error('[Supabase] getDashboardRecords sessions failed:', sessionError.code ?? sessionError.message);
        const err = new Error('Failed to load dashboard interview data.');
        err.code = 'DB_READ_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return {
        briefs,
        sessions: (sessionRows || []).map(mapRowToInterviewSession),
      };
    },
  };
}
