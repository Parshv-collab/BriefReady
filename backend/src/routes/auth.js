import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { refreshSchema, signInSchema, signUpSchema } from '../schemas/authSchemas.js';
import { createRequireAuth } from '../auth/requireAuth.js';

const AUTH_ERROR_STATUS = {
  EMAIL_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  EMAIL_NOT_CONFIRMED: 401,
  WEAK_PASSWORD: 400,
  INVALID_SESSION: 401,
  AUTH_RATE_LIMITED: 429,
  AUTH_NOT_CONFIGURED: 503,
};

function sendAuthError(res, error, fallbackCode) {
  const code = error?.code && AUTH_ERROR_STATUS[error.code] ? error.code : fallbackCode;
  const status = AUTH_ERROR_STATUS[code] ?? error?.statusCode ?? 400;
  const response = {
    error: code,
    message:
      code === 'EMAIL_TAKEN'
        ? 'An account with this email already exists. Please sign in instead.'
        : code === 'INVALID_CREDENTIALS'
          ? 'Email or password is incorrect.'
          : code === 'EMAIL_NOT_CONFIRMED'
            ? 'Please confirm your email address before signing in.'
            : code === 'WEAK_PASSWORD'
              ? 'Password is too weak. Use at least 8 characters.'
              : code === 'INVALID_SESSION'
                ? 'Your session is invalid or has expired. Please sign in again.'
                : code === 'AUTH_RATE_LIMITED'
                  ? 'Too many authentication attempts. Please wait and try again.'
                  : code === 'AUTH_NOT_CONFIGURED'
                    ? 'Authentication is not configured on the server.'
                    : 'Authentication request failed.',
  };
  return res.status(status).json(response);
}

/**
 * Authentication endpoints. Supabase Auth performs signup/login; the backend
 * returns its session tokens to the browser and never exposes the anon key.
 */
export function createAuthRouter({ authService }) {
  const router = Router();

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'AUTH_RATE_LIMITED',
      message: 'Too many authentication attempts. Please wait and try again.',
    },
  });

  const requireAuth = createRequireAuth({ authService });

  router.post('/auth/signup', authLimiter, async (req, res, next) => {
    try {
      const parsed = signUpSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: 'INVALID_SIGNUP_INPUT',
          message: 'Enter a valid email address and a password of at least 8 characters.',
          details: parsed.error.flatten(),
        });
      }
      if (!authService || typeof authService.signUp !== 'function') {
        return sendAuthError(res, { code: 'AUTH_NOT_CONFIGURED' }, 'AUTH_NOT_CONFIGURED');
      }

      const result = await authService.signUp(parsed.data);
      if (!result?.session) {
        return res.status(201).json({
          user: result?.user ?? null,
          session: null,
          requiresEmailConfirmation: true,
        });
      }

      return res.status(201).json({
        user: result.user,
        session: result.session,
        requiresEmailConfirmation: false,
      });
    } catch (error) {
      return sendAuthError(res, error, 'SIGNUP_FAILED');
    }
  });

  router.post('/auth/login', authLimiter, async (req, res, next) => {
    try {
      const parsed = signInSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: 'INVALID_LOGIN_INPUT',
          message: 'Enter a valid email address and password.',
          details: parsed.error.flatten(),
        });
      }
      if (!authService || typeof authService.signIn !== 'function') {
        return sendAuthError(res, { code: 'AUTH_NOT_CONFIGURED' }, 'AUTH_NOT_CONFIGURED');
      }

      const result = await authService.signIn(parsed.data);
      if (!result?.session) {
        return sendAuthError(res, { code: 'INVALID_SESSION' }, 'INVALID_SESSION');
      }

      return res.status(200).json({ user: result.user, session: result.session });
    } catch (error) {
      return sendAuthError(res, error, 'LOGIN_FAILED');
    }
  });

  router.post('/auth/refresh', authLimiter, async (req, res, next) => {
    try {
      const parsed = refreshSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return sendAuthError(res, { code: 'INVALID_SESSION' }, 'INVALID_SESSION');
      }
      if (!authService || typeof authService.refresh !== 'function') {
        return sendAuthError(res, { code: 'AUTH_NOT_CONFIGURED' }, 'AUTH_NOT_CONFIGURED');
      }

      const result = await authService.refresh(parsed.data.refreshToken);
      if (!result?.session) {
        return sendAuthError(res, { code: 'INVALID_SESSION' }, 'INVALID_SESSION');
      }
      return res.status(200).json({ user: result.user, session: result.session });
    } catch (error) {
      return sendAuthError(res, error, 'INVALID_SESSION');
    }
  });

  router.get('/auth/session', requireAuth, (req, res) => {
    res.status(200).json({ user: req.user });
  });

  router.post('/auth/logout', requireAuth, async (req, res, next) => {
    try {
      if (authService && typeof authService.signOut === 'function') {
        await authService.signOut(req.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '');
      }
      return res.status(204).end();
    } catch (error) {
      // The client discards its tokens regardless; never block logout on revocation.
      console.error('[BriefReady] signOut failed:', error?.message ?? error);
      return next();
    }
  });

  return router;
}
