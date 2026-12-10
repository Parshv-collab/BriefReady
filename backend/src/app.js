import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { createBriefsRouter } from './routes/briefs.js';
import { createInterviewRouter } from './routes/interview.js';
import { createAuthRouter } from './routes/auth.js';

export function createApp({
  repository,
  authService = null,
  knowledgeRepository = null,
  geminiClientProvider = null,
  useGeminiInteractions = false,
  analyzeWithAI,
  processClarificationsWithAI,
  startInterviewWithAI,
  evaluateInterviewTurnWithAI,
}) {
  const app = express();
  // Behind a proxy (e.g. Render) the platform sends X-Forwarded-For;
  // trust the proxy so rate-limit key generation and req.ip are correct.
  app.set('trust proxy', 1);

  // Allowed browser origins: the local dev origin, plus the production
  // frontend origin from FRONTEND_URL (and legacy CLIENT_ORIGIN).
  // CORS never uses a wildcard; only explicitly allowed origins are reflected.
  const allowedOrigins = new Set([
    'http://localhost:5173',
    // Deployed frontend origin (used when FRONTEND_URL is not configured).
    'https://briefready-forntend.onrender.com',
  ]);
  if (process.env.FRONTEND_URL) {
    allowedOrigins.add(process.env.FRONTEND_URL);
  }
  if (process.env.CLIENT_ORIGIN) {
    allowedOrigins.add(process.env.CLIENT_ORIGIN);
  }

  app.use(
    cors({
      origin: [...allowedOrigins],
    })
  );
  app.use(express.json({ limit: '32kb' }));

  const generalLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10000,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please slow down.',
    },
  });

  app.use('/api', generalLimiter);

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'briefready-backend',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', createAuthRouter({ authService }));
  app.use(
    '/api',
    createInterviewRouter({
      repository,
      authService,
      knowledgeRepository,
      geminiClientProvider,
      useGeminiInteractions,
      startInterviewWithAI,
      evaluateInterviewTurnWithAI,
    })
  );
  app.use(
    '/api',
    createBriefsRouter({
      repository,
      authService,
      knowledgeRepository,
      geminiClientProvider,
      useGeminiInteractions,
      analyzeWithAI,
      processClarificationsWithAI,
    })
  );

  // Handle oversized JSON payloads cleanly
  app.use((err, _req, res, next) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the 32kb limit.',
      });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: 'MALFORMED_JSON',
        message: 'Request body is not valid JSON.',
      });
    }
    return next(err);
  });

  // Centralized error handler (never logs or exposes secrets/tokens/internal DB details)
  app.use((err, _req, res, _next) => {
    const statusCode = err.statusCode || 500;
    const code = err.code || 'INTERNAL_SERVER_ERROR';
    if (statusCode >= 500) {
      console.error(`[BriefReady Error] ${statusCode} ${code}:`, err.message);
    }
    const isProdServerErr = statusCode >= 500 && process.env.NODE_ENV === 'production';
    const response = {
      error: code,
      message: isProdServerErr
        ? 'An internal server error occurred.'
        : err.message || 'An unexpected error occurred.',
    };
    if (err.details && statusCode < 500) {
      response.details = err.details;
    }
    res.status(statusCode).json(response);
  });

  return app;
}
