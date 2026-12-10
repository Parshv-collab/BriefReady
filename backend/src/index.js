import dotenv from 'dotenv';
import { createApp } from './app.js';
import { createSupabaseBriefRepository } from './db/supabase.js';
import { createSupabaseAuthService } from './auth/authService.js';
import { createSupabaseTrainingRepository } from './training/trainingRepository.js';
import {
  analyzeProjectRequest,
  evaluateInterviewTurn,
  processClarificationAnswers,
  startInterviewQuestion,
} from './services/nvidiaNim.js';

dotenv.config();

const PORT = process.env.PORT || 3001;

function isUsable(value) {
  return Boolean(value) && !String(value).startsWith('your_');
}

/**
 * Reports missing configuration once at boot. Secrets are never printed.
 * The server still starts so health checks and configured features work.
 */
function logStartupConfiguration() {
  const problems = [];
  if (!isUsable(process.env.SUPABASE_URL) || !isUsable(process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    problems.push('database (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) — data routes will return 503 DB_NOT_CONFIGURED');
  }
  if (!isUsable(process.env.SUPABASE_ANON_KEY)) {
    problems.push('authentication (SUPABASE_ANON_KEY) — /api/auth/* will return 503 AUTH_NOT_CONFIGURED');
  }
  if (!isUsable(process.env.GEMINI_API_KEY) && !isUsable(process.env.NVIDIA_NIM_API_KEY)) {
    problems.push('AI provider (GEMINI_API_KEY or NVIDIA_NIM_API_KEY) — analysis and interview routes will return 503 AI_NOT_CONFIGURED');
  }

  if (problems.length === 0) {
    console.log('[BriefReady] Configuration: database, auth, and AI provider are configured.');
    return;
  }
  console.warn('[BriefReady] Limited configuration — some features are unavailable:');
  for (const problem of problems) console.warn(`  - ${problem}`);
  console.warn('  See .env.example and SETUP_AND_DEPLOYMENT.md.');
}

logStartupConfiguration();

const repository = createSupabaseBriefRepository();
const authService = createSupabaseAuthService();
const knowledgeRepository = createSupabaseTrainingRepository();
const useGeminiInteractions = Boolean(
  process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.startsWith('your_')
);
const app = createApp({
  repository,
  authService,
  knowledgeRepository,
  useGeminiInteractions,
  analyzeWithAI: analyzeProjectRequest,
  processClarificationsWithAI: processClarificationAnswers,
  startInterviewWithAI: startInterviewQuestion,
  evaluateInterviewTurnWithAI: evaluateInterviewTurn,
});

const server = app.listen(PORT, () => {
  console.log(`BriefReady backend listening on http://localhost:${PORT}`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `[BriefReady] Port ${PORT} is already in use. Stop the other process or set PORT in backend/.env.`
    );
    process.exit(1);
  }
  console.error('[BriefReady] Server error:', error.message);
  process.exit(1);
});
