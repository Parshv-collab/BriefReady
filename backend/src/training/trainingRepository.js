import { getSupabaseAdminClient } from '../db/supabase.js';

/**
 * Private service_role-only repository for BriefReady AI Training & Knowledge Library.
 * Never imported by production brief, interview, or dashboard routes.
 */
export function createSupabaseTrainingRepository(clientProvider = getSupabaseAdminClient) {
  return {
    async getControlFlag(controlKey) {
      const sb = clientProvider();
      const { data, error } = await sb
        .from('training_system_controls')
        .select('enabled')
        .eq('control_key', controlKey)
        .maybeSingle();
      if (error) throw new Error(`Failed to read control ${controlKey}: ${error.message}`);
      return data?.enabled ?? false;
    },

    async createBatch(batch) {
      const sb = clientProvider();
      const { data, error } = await sb
        .from('training_batches')
        .insert(batch)
        .select('*')
        .single();
      if (error) throw new Error(`createBatch failed: ${error.message}`);
      return data;
    },

    async insertTrainingProjects(projects) {
      const sb = clientProvider();
      const { data, error } = await sb
        .from('training_projects')
        .insert(projects)
        .select('*');
      if (error) throw new Error(`insertTrainingProjects failed: ${error.message}`);
      return data;
    },

    async updateProjectValidation(id, { validation_status, validator_notes }) {
      const sb = clientProvider();
      const { data, error } = await sb
        .from('training_projects')
        .update({ validation_status, validator_notes })
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw new Error(`updateProjectValidation failed: ${error.message}`);
      return data;
    },

    async listValidatedProjects({ batchId, split } = {}) {
      const sb = clientProvider();
      let query = sb
        .from('training_projects')
        .select('*')
        .eq('validation_status', 'validated')
        .eq('is_active', true);
      if (batchId) query = query.eq('batch_id', batchId);
      if (split) query = query.eq('split', split);
      const { data, error } = await query.order('created_at', { ascending: true });
      if (error) throw new Error(`listValidatedProjects failed: ${error.message}`);
      return data ?? [];
    },

    async insertEvaluation(evalRow) {
      const sb = clientProvider();
      const { data, error } = await sb
        .from('training_evaluations')
        .insert(evalRow)
        .select('*')
        .single();
      if (error) throw new Error(`insertEvaluation failed: ${error.message}`);
      return data;
    },

    async listEvaluationsForTrainProjects({ runId, mode }) {
      const sb = clientProvider();
      const { data, error } = await sb
        .from('training_evaluations')
        .select('*, training_projects!inner(id, batch_id, split, archetype, behaviour_tags, original_request)')
        .eq('run_id', runId)
        .eq('mode', mode)
        .eq('training_projects.split', 'train');
      if (error) throw new Error(`listEvaluationsForTrainProjects failed: ${error.message}`);
      return data ?? [];
    },

    async insertLessonWithSources({ lesson, sources }) {
      const sb = clientProvider();
      const { data: createdLesson, error: lErr } = await sb
        .from('knowledge_lessons')
        .insert({ ...lesson, active: false })
        .select('*')
        .single();
      if (lErr) throw new Error(`insertLesson failed: ${lErr.message}`);

      const { error: sErr } = await sb
        .from('knowledge_lesson_sources')
        .insert(sources.map((s) => ({ ...s, lesson_id: createdLesson.id })));
      if (sErr) throw new Error(`insertLessonSources failed: ${sErr.message}`);

      if (lesson.independent_validation?.approved === true) {
        const { data: activated, error: aErr } = await sb
          .from('knowledge_lessons')
          .update({ active: true })
          .eq('id', createdLesson.id)
          .select('*')
          .single();
        if (aErr) throw new Error(`activateLesson failed: ${aErr.message}`);
        return activated;
      }

      return createdLesson;
    },

    async listActiveLessons() {
      const sb = clientProvider();
      const { data, error } = await sb
        .from('knowledge_lessons')
        .select('*')
        .eq('active', true)
        .order('validation_score', { ascending: false });
      if (error) throw new Error(`listActiveLessons failed: ${error.message}`);
      return data ?? [];
    },
  };
}
