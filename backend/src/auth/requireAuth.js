function bearerToken(req) {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/**
 * Express middleware enforcing a verified Supabase Auth session.
 *
 * Ownership is derived exclusively from the verified token (`req.ownerId`).
 * A user id sent in the body, query string, or any custom header is ignored,
 * so it can never be used as proof of ownership.
 */
export function createRequireAuth({ authService }) {
  return async function requireAuth(req, res, next) {
    const token = bearerToken(req);

    if (!token) {
      return res.status(401).json({
        error: 'AUTH_REQUIRED',
        message: 'Authentication required. Please sign in.',
      });
    }

    if (!authService || typeof authService.getUser !== 'function') {
      return res.status(503).json({
        error: 'AUTH_NOT_CONFIGURED',
        message: 'Authentication is not configured on the server.',
      });
    }

    try {
      const user = await authService.getUser(token);
      if (!user?.id) {
        return res.status(401).json({
          error: 'INVALID_SESSION',
          message: 'Your session is invalid or has expired. Please sign in again.',
        });
      }

      req.user = { id: user.id, email: user.email ?? null };
      req.ownerId = user.id;
      return next();
    } catch (error) {
      if (error?.code === 'AUTH_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'AUTH_NOT_CONFIGURED',
          message: 'Authentication is not configured on the server.',
        });
      }
      return next(error);
    }
  };
}
