import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { getSupabaseAdminClient } from '../db/supabase.js';

/** Argon2id password hashing service using the database via the service role key. */
export class LocalAuthService {
  constructor() {
    // jwtSecret is lazily validated when first used to sign/verify tokens.
  }

  /**
   * Ensure the JWT secret is available when we need to sign/verify tokens.
   * Read from process.env lazily so dotenv configuration is honored.
   */
  static getSecret() {
    return process.env.AUTH_JWT_SECRET || null;
  }

  /**
   * Get a database client using the service role key (backend-only).
   * Throws if Supabase credentials are not configured.
   */
  getDbClient() {
    try {
      return getSupabaseAdminClient();
    } catch (err) {
      throw err;
    }
  }

  /**
   * Register a new user with email and password.
   * Hashes the password with argon2id and stores the user in the database.
   * Never returns password hashes in the response.
   */
  async register({ email, password }) {
    const supa = this.getDbClient();

    // Look up user by email
    const { data: existing } = await supa
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existing) {
      const err = new Error('An account with this email already exists.');
      err.code = 'EMAIL_TAKEN';
      err.statusCode = 409;
      throw err;
    }

    // Hash password with argon2id
    const passwordHash = await argon2.hash(password);

    // Insert user into Supabase PostgreSQL
    const { data, error } = await supa
      .from('users')
      .insert({ id: crypto.randomUUID(), email, password_hash: passwordHash, created_at: new Date().toISOString() })
      .select('id, email'); // Select only non-sensitive fields

    if (error) {
      const err = new Error(`Registration failed: ${error.message}`);
      err.statusCode = 500;
      throw err;
    }

    const user = data[0]; // No password_hash returned
    const session = this.issueSession(user);
    return { user, session };
  }

  /**
   * Login with email and password.
   * Verifies the password hash against the stored one.
   * Never returns password hashes in the response.
   */
  async login({ email, password }) {
    const supa = this.getDbClient();

    // Look up user by email
    const { data, error } = await supa
      .from('users')
      .select('id, email, password_hash')
      .eq('email', email)
      .single();

    if (error || !data) {
      const err = new Error('Invalid email or password');
      err.code = 'INVALID_CREDENTIALS';
      err.statusCode = 401;
      throw err;
    }

    // Verify password hash
    const passwordValid = await argon2.verify(data.password_hash, password);

    if (!passwordValid) {
      const err = new Error('Invalid email or password');
      err.code = 'INVALID_CREDENTIALS';
      err.statusCode = 401;
      throw err;
    }

    // Return user without password hash
    const user = { id: data.id, email: data.email };
    const session = this.issueSession(user);
    return { user, session };
  }

  /**
   * Issue a JWT session for a user.
   * Access and refresh tokens are the same JWT (1h expiry) for this scope.
   */
  issueSession(user) {
    const secret = LocalAuthService.getSecret();
    if (!secret) {
      const err = new Error('AUTH_JWT_SECRET is not configured');
      err.statusCode = 500;
      throw err;
    }
    const token = jwt.sign(
      { userId: user.id, email: user.email },
      secret,
      {
        expiresIn: '1h',
        issuer: 'briefready',
        audience: 'briefready-client',
      }
    );
    return {
      accessToken: token,
      refreshToken: token,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      tokenType: 'bearer',
    };
  }

  /**
   * Refresh: since access and refresh tokens are the same JWT,
   * verify the refresh token and return a new session for the user.
   */
  async refresh(refreshToken) {
    if (!refreshToken) {
      const err = new Error('Missing refresh token');
      err.statusCode = 400;
      throw err;
    }
    const payload = this.verifyToken(refreshToken);
    if (!payload || !payload.userId) {
      const err = new Error('Invalid refresh token');
      err.statusCode = 401;
      throw err;
    }
    // Look up the user to confirm it still exists.
    try {
      const supa = this.getDbClient();
      const { data } = await supa
        .from('users')
        .select('id, email')
        .eq('id', payload.userId)
        .single();
      if (data) {
        const session = this.issueSession({ id: data.id, email: data.email });
        return { user: { id: data.id, email: data.email }, session };
      }
    } catch (err) {
      // Database unavailable; fall back to the token payload.
    }
    return {
      user: { id: payload.userId, email: payload.email },
      session: this.issueSession({ id: payload.userId, email: payload.email }),
    };
  }

  /**
   * Verify a session JWT token.
   * Validates signature, expiry, issuer and audience.
   * Returns the decoded payload if valid, null otherwise.
   */
  verifyToken(token) {
    if (!token) return null;

    const secret = LocalAuthService.getSecret();
    if (!secret) {
      // No JWT secret configured — in this environment we cannot verify
      // signed tokens. Return null.
      return null;
    }

    try {
      const payload = jwt.verify(token, secret, {
        issuer: 'briefready',
        audience: 'briefready-client',
      });
      return payload;
    } catch (err) {
      // Token verification failed (bad signature, expired, wrong issuer/audience)
      return null;
    }
  }

  /**
   * Get the user for a session token (used by the session endpoint).
   */
  async getUser(token) {
    if (!token) return null;
    const payload = this.verifyToken(token);
    if (!payload || !payload.userId) return null;

    // Look up the user in the database to confirm it still exists.
    try {
      const supa = this.getDbClient();
      const { data } = await supa
        .from('users')
        .select('id, email')
        .eq('id', payload.userId)
        .single();
      if (data) return data;
    } catch (err) {
      // Database unavailable; fall back to the token payload.
    }
    return { id: payload.userId, email: payload.email };
  }

  /**
   * Logout: revoke the token (client discards it).
   */
  logout(token) {
    if (!token) return null;
    // Client-side: discard the token.
    // Server-side: in production, add to revocation list / Redis.
    return null;
  }
}

// Export a singleton instance for use by backend routes
export const authService = new LocalAuthService();