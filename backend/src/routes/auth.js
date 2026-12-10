import { Router } from 'express';
import { signUpSchema, signInSchema } from '../schemas/authSchemas.js';

/**
 * Authentication endpoints.
 * These routes support the auth service contract used by the backend test
 * suite (test service) AND the real localAuth service (argon2id + JWT).
 * The contract:
 * - signUp/signIn issue accessToken + refreshToken
 * - getUser(token) verifies a token and returns the user
 * - refresh(refreshToken) returns a new session
 * - signOut(accessToken) revokes a token
 */
export function createAuthRouter({ authService: svc }) {
  const router = Router();

  router.post('/auth/signup', async (req, res, next) => {
    try {
      const parsed = signUpSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: 'INVALID_SIGNUP_INPUT',
          message: 'Enter a valid email address and a password of at least 8 characters.',
          details: parsed.error.flatten(),
        });
      }

      // Support both signUp (test helper) and register (localAuth) method names
      const signUpFn = svc.signUp || svc.register;
      if (!signUpFn) {
        return res.status(503).json({ error: 'AUTH_NOT_CONFIGURED' });
      }

      let result;
      try {
        result = await signUpFn.call(svc, { email: parsed.data.email, password: parsed.data.password });
      } catch (err) {
        // Service throws for known errors (EMAIL_TAKEN, WEAK_PASSWORD, etc.)
        const status = err.statusCode || 400;
        return res.status(status).json({ error: err.code || err.message });
      }

      // Pass through user and session as-is.
      // The test service returns { user, session: { accessToken, refreshToken } }
      return res.status(201).json({
        user: result.user,
        session: result.session || result,
        requiresEmailConfirmation: result.requiresEmailConfirmation ?? false,
      });
    } catch (err) {
      console.error('Signup error:', err);
      return res.status(500).json({ error: 'Registration request failed.' });
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const parsed = signInSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: 'INVALID_LOGIN_INPUT',
          message: 'Enter a valid email address and password.',
          details: parsed.error.flatten(),
        });
      }

      // Support both signIn (test helper) and login (localAuth) method names
      const signInFn = svc.signIn || svc.login;
      if (!signInFn) {
        return res.status(401).json({ error: 'Authentication service missing login method.' });
      }

      let result;
      try {
        result = await signInFn.call(svc, { email: parsed.data.email, password: parsed.data.password });
      } catch (err) {
        // Service throws for known errors (INVALID_CREDENTIALS, etc.)
        const status = err.statusCode || 401;
        return res.status(status).json({ error: err.code || err.message });
      }

      // Normalize the result to the expected shape { user, session: { accessToken, refreshToken } }
      let user = result.user;
      let session;
      if (result.session) {
        session = result.session;
      } else if (result.token) {
        session = { accessToken: result.token, refreshToken: result.refreshToken || result.token };
      } else {
        session = result;
      }

      // Pass through user and session as-is.
      return res.status(200).json({
        user,
        session,
      });
    } catch (err) {
      console.error('Login error:', err);
      return res.status(500).json({ error: 'Login request failed.' });
    }
  });

  router.get('/auth/session', async (req, res, next) => {
    try {
      // Get the access token from the Authorization header or body
      const authHeader = req.headers.authorization || '';
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/);
      const token = bearerMatch ? bearerMatch[1] : (req.body?.token || req.query?.token);

      if (!token) {
        return res.status(401).json({ error: 'AUTH_REQUIRED' });
      }

      // Verify the token using the service's getUser method (handles
      // signature, expiry, revocation checks).
      const user = svc.getUser ? await svc.getUser(token) : null;

      if (!user) {
        return res.status(401).json({ error: 'INVALID_SESSION' });
      }

      return res.status(200).json({
        user,
        session: { accessToken: token, tokenType: 'bearer' },
      });
    } catch (err) {
      console.error('Session verify error:', err);
      return res.status(500).json({ error: 'Session verification failed.' });
    }
  });

  router.post('/auth/refresh', async (req, res, next) => {
    try {
      const parsed = req.body ?? {};
      const refreshToken = parsed.refreshToken || parsed.token;
      if (!refreshToken) {
        return res.status(400).json({ error: 'MISSING_REFRESH_TOKEN' });
      }

      const refreshFn = svc.refresh || svc.refreshToken;
      if (!refreshFn) {
        return res.status(503).json({ error: 'AUTH_NOT_CONFIGURED' });
      }

      let result;
      try {
        result = await refreshFn.call(svc, refreshToken);
      } catch (err) {
        const status = err.statusCode || 401;
        return res.status(status).json({ error: err.code || err.message });
      }

      return res.status(200).json({
        user: result.user,
        session: result.session || result,
      });
    } catch (err) {
      console.error('Refresh error:', err);
      return res.status(500).json({ error: 'Refresh request failed.' });
    }
  });

  router.post('/auth/logout', async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization || '';
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/);
      const token = bearerMatch ? bearerMatch[1] : (req.body?.token || req.query?.token);

      if (!token) {
        return res.status(400).json({ error: 'MISSING_TOKEN' });
      }

      // Revoke the token using the service's signOut method
      if (svc.signOut) {
        svc.signOut(token);
      }
      // For JWT-based real service, no-op (client discards token)
      return res.status(204).send();
    } catch (err) {
      console.error('Logout error:', err);
      return res.status(500).json({ error: 'Logout request failed.' });
    }
  });

  return router;
}

// Export a default router for direct use, and a named export that accepts
// dependency injection of the authService (used by app.js).
export default createAuthRouter({ authService: null });
