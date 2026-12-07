import crypto from 'node:crypto';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Generates a cryptographically secure UUID v4 workspace token.
 */
export function generateWorkspaceToken() {
  return crypto.randomUUID();
}

/**
 * Validates that a workspace token is a well-formed UUID v4.
 */
export function isValidWorkspaceToken(token) {
  return typeof token === 'string' && UUID_V4_REGEX.test(token.trim());
}

/**
 * Hashes a workspace token with SHA-256 for safe database storage and lookup.
 */
export function hashWorkspaceToken(token) {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

/**
 * Express middleware that requires a valid X-Workspace-Token header.
 * Attaches only the SHA-256 hash (`req.ownerTokenHash`) and never logs or echoes the raw token.
 */
export function requireWorkspaceToken(req, res, next) {
  const token = req.get('x-workspace-token');

  if (!token) {
    return res.status(401).json({
      error: 'WORKSPACE_TOKEN_REQUIRED',
      message: 'Missing X-Workspace-Token header.',
    });
  }

  if (!isValidWorkspaceToken(token)) {
    return res.status(401).json({
      error: 'INVALID_WORKSPACE_TOKEN',
      message: 'X-Workspace-Token must be a valid UUID v4.',
    });
  }

  req.ownerTokenHash = hashWorkspaceToken(token);
  return next();
}
