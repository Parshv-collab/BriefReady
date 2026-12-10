import { createClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../db/supabase.js';

let cachedClient = null;

function notConfigured() {
  const err = new Error('Authentication is not configured on the server.');
  err.code = 'AUTH_NOT_CONFIGURED';
  err.statusCode = 503;
  return err;
}

/**
 * Supabase Auth (GoTrue) client using the public anon key.
 * Only the backend talks to it; the browser never receives the key.
 */
function getAuthClient() {
  if (cachedClient) return cachedClient;

  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;

  if (!url || !anonKey || url.startsWith('your_') || anonKey.startsWith('your_')) {
    throw notConfigured();
  }

  cachedClient = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return cachedClient;
}

function mapUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email ?? null,
    emailConfirmedAt: user.email_confirmed_at ?? null,
  };
}

function mapSession(session) {
  if (!session) return null;
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ?? null,
    tokenType: session.token_type ?? 'bearer',
  };
}

function authError(error, fallbackCode) {
  const message = `${error?.message ?? ''}`.toLowerCase();
  let code = fallbackCode;
  if (message.includes('already registered') || message.includes('already exists')) {
    code = 'EMAIL_TAKEN';
  } else if (message.includes('invalid login credentials')) {
    code = 'INVALID_CREDENTIALS';
  } else if (message.includes('email not confirmed')) {
    code = 'EMAIL_NOT_CONFIRMED';
  } else if (message.includes('password should be')) {
    code = 'WEAK_PASSWORD';
  } else if (message.includes('rate limit') || message.includes('too many')) {
    code = 'AUTH_RATE_LIMITED';
  } else if (message.includes('invalid') && message.includes('token')) {
    code = 'INVALID_SESSION';
  }

  const err = new Error(error?.message || 'Authentication request failed.');
  err.code = code;
  err.statusCode =
    code === 'INVALID_CREDENTIALS' || code === 'INVALID_SESSION' || code === 'EMAIL_NOT_CONFIRMED'
      ? 401
      : code === 'EMAIL_TAKEN'
        ? 409
        : code === 'WEAK_PASSWORD'
          ? 400
          : code === 'AUTH_RATE_LIMITED'
            ? 429
            : 400;
  return err;
}

/**
 * Server-side facade over Supabase Auth. It is the single authentication
 * system for BriefReady: no parallel credential store exists.
 */
export function createSupabaseAuthService() {
  return {
    async signUp({ email, password }) {
      const client = getAuthClient();
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) throw authError(error, 'SIGNUP_FAILED');
      return {
        user: mapUser(data?.user),
        session: mapSession(data?.session),
        // Supabase returns a user but no session when email confirmation is on.
        requiresEmailConfirmation: Boolean(data?.user) && !data?.session,
      };
    },

    async signIn({ email, password }) {
      const client = getAuthClient();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw authError(error, 'INVALID_CREDENTIALS');
      return { user: mapUser(data?.user), session: mapSession(data?.session) };
    },

    async refresh(refreshToken) {
      const client = getAuthClient();
      const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data?.session) throw authError(error, 'INVALID_SESSION');
      return { user: mapUser(data?.user), session: mapSession(data.session) };
    },

    /**
     * Verifies an access token with Supabase Auth. Never trusts claims decoded
     * locally or any user id supplied by the browser.
     */
    async getUser(accessToken) {
      if (!accessToken) return null;
      const client = getAuthClient();
      const { data, error } = await client.auth.getUser(accessToken);
      if (error || !data?.user) return null;
      return mapUser(data.user);
    },

    async signOut(accessToken) {
      let admin = null;
      try {
        admin = getSupabaseAdminClient();
      } catch {
        admin = null;
      }
      if (!admin) return;
      // Revoke the session server-side so a stolen refresh token stops working.
      await admin.auth.admin.signOut(accessToken, 'global');
    },
  };
}
