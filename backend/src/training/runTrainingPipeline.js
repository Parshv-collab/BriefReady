import { createSupabaseTrainingRepository } from './trainingRepository.js';
import { generateSyntheticBatch } from './trainer.js';
import { validateProjectIndependently } from './independentValidator.js';
import { evaluateSingleProject, summarizeEvalResults } from './evaluator.js';
import { distillLessonsFromTrainRun } from './distiller.js';

function parseArg(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  if (!found) return fallback;
  const num = Number(found.slice(prefix.length));
  return Number.isFinite(num) ? num : found.slice(prefix.length);
}

async function main() {
  const trainPerArchetype = parseArg('train', 16);
  const unseenPerArchetype = parseArg('unseen', 4);
  const runId = `run-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const batchCode = `batch-${runId}`;

  const repository = createSupabaseTrainingRepository();

  console.log(`[1/5] Generating synthetic batch (${trainPerArchetype * 5} train / ${unseenPerArchetype * 5} unseen_eval)...`);
  const { batch, projects } = await generateSyntheticBatch({
    repository,
    batchCode,
    purpose: 'initial_benchmark',
    trainPerArchetype,
    unseenPerArchetype,
  });
  console.log(`Generated ${projects.length} pending projects in batch ${batch.batch_code}.`);

  console.log('[2/5] Running independent validation...');
  let validatedCount = 0;
  for (const project of projects) {
    const result = await validateProjectIndependently(project);
    await repository.updateProjectValidation(project.id, result);
    if (result.validation_status === 'validated') validatedCount += 1;
  }
  console.log(`Validated ${validatedCount}/${projects.length} synthetic projects.`);

  const trainProjects = await repository.listValidatedProjects({ batchId: batch.id, split: 'train' });
  const unseenProjects = await repository.listValidatedProjects({ batchId: batch.id, split: 'unseen_eval' });

  console.log('[3/5] Running Baseline evaluation (zero retrieval)...');
  const baselineTrain = [];
  for (const p of trainProjects) {
    baselineTrain.push(await evaluateSingleProject({ project: p, repository, runId, mode: 'baseline' }));
  }
  const baselineUnseen = [];
  for (const p of unseenProjects) {
    baselineUnseen.push(await evaluateSingleProject({ project: p, repository, runId, mode: 'baseline' }));
  }
  console.log('Baseline Train:', summarizeEvalResults(baselineTrain));
  console.log('Baseline Unseen:', summarizeEvalResults(baselineUnseen));

  console.log('[4/5] Distilling & independently validating lessons from train split only...');
  const lessons = await distillLessonsFromTrainRun({ repository, runId, mode: 'baseline' });
  const activeCount = lessons.filter((l) => l.active).length;
  console.log(`Distilled ${lessons.length} lessons (${activeCount} independently approved & activated).`);

  console.log('[5/5] Running RAG evaluation on identical train & unseen_eval sets...');
  const ragTrain = [];
  for (const p of trainProjects) {
    ragTrain.push(
      await evaluateSingleProject({
        project: p,
        repository,
        runId,
        mode: 'rag',
        knowledgeSnapshotVersion: runId,
      })
    );
  }
  const ragUnseen = [];
  for (const p of unseenProjects) {
    ragUnseen.push(
      await evaluateSingleProject({
        project: p,
        repository,
        runId,
        mode: 'rag',
        knowledgeSnapshotVersion: runId,
      })
    );
  }
  console.log('RAG Train:', summarizeEvalResults(ragTrain));
  console.log('RAG Unseen:', summarizeEvalResults(ragUnseen));
}

main().catch((err) => {
  console.error('Training pipeline failed:', err.message);
  process.exit(1);
});
