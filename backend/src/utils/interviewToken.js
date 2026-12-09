import crypto from 'node:crypto';

const INTERVIEW_TOKEN_REGEX = /^[A-Za-z0-9_-]{32,64}$/;

/**
 * Generates a 256-bit cryptographically random URL-safe interview token.
 */
export function generateInterviewToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Validates the format of a client interview token without logging it.
 */
export function isValidInterviewToken(token) {
  return typeof token === 'string' && INTERVIEW_TOKEN_REGEX.test(token.trim());
}

/**
 * Hashes an interview token with SHA-256 for database lookup.
 */
export function hashInterviewToken(token) {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}
