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
 * Maps a database row to the public API brief shape (never exposing owner_token_hash).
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
  };
}

/**
 * Supabase-backed repository for briefs, scoped strictly by ownerTokenHash.
 */
export function createSupabaseBriefRepository(clientProvider = getSupabaseAdminClient) {
  return {
    async createBrief(brief, ownerTokenHash) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .insert({
          id: brief.id,
          version: brief.version ?? 1,
          owner_token_hash: ownerTokenHash,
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

    async listBriefsByOwner(ownerTokenHash) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .select('id, client_label, editable_brief, created_at, updated_at, outcome_verified_at')
        .eq('owner_token_hash', ownerTokenHash)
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

    async getBriefById(id, ownerTokenHash) {
      const supabase = clientProvider();
      const { data, error } = await supabase
        .from('briefs')
        .select('*')
        .eq('id', id)
        .eq('owner_token_hash', ownerTokenHash)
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

    async updateEditableBrief(id, ownerTokenHash, expectedVersion, updates) {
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

      const { data, error } = await supabase
        .from('briefs')
        .update(payload)
        .eq('id', id)
        .eq('owner_token_hash', ownerTokenHash)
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

    async saveClarificationUpdate(id, ownerTokenHash, expectedVersion, updates) {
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
        .eq('owner_token_hash', ownerTokenHash)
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
  };
}
