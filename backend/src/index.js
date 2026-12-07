import dotenv from 'dotenv';
import { createApp } from './app.js';
import { createSupabaseBriefRepository } from './db/supabase.js';
import {
  analyzeProjectRequest,
  processClarificationAnswers,
} from './services/nvidiaNim.js';

dotenv.config();

const PORT = process.env.PORT || 3001;

const repository = createSupabaseBriefRepository();
const app = createApp({
  repository,
  analyzeWithAI: analyzeProjectRequest,
  processClarificationsWithAI: processClarificationAnswers,
});

app.listen(PORT, () => {
  console.log(`BriefReady backend listening on http://localhost:${PORT}`);
});
