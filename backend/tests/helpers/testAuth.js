import crypto from 'node:crypto';

/**
 * Deterministic auth service used by the backend test suite.
 *
 * Access tokens have the shape `test-<userId>` and `test-expired-<userId>`,
 * so a test can prove which identity a request authenticated as — and can
 * prove that an expired token is rejected — without calling Supabase.
 */
export function createTestAuthService({ seedAccounts = [] } = {}) {
  const accounts = new Map(); // email -> { id, email, password }
  const refreshTokens = new Map(); // refresh token -> userId
  const accessTokens = new Map(); // access token -> userId
  const revoked = new Set();

  function issueSession(user) {
    const accessToken = `test-${user.id}-${crypto.randomUUID().slice(0, 8)}`;
    accessTokens.set(accessToken, user.id);
    const refreshToken = `test-refresh-${crypto.randomUUID()}`;
    refreshTokens.set(refreshToken, user.id);
    return {
      accessToken,
      refreshToken,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      tokenType: 'bearer',
    };
  }

  function publicUser(user) {
    return { id: user.id, email: user.email, emailConfirmedAt: new Date(0).toISOString() };
  }

  for (const account of seedAccounts) {
    accounts.set(account.email, {
      id: account.id ?? crypto.randomUUID(),
      email: account.email,
      password: account.password,
    });
  }

  return {
    accounts,

    async signUp({ email, password }) {
      if (accounts.has(email)) {
        const err = new Error('User already registered');
        err.code = 'EMAIL_TAKEN';
        err.statusCode = 409;
        throw err;
      }
      const user = { id: crypto.randomUUID(), email, password };
      accounts.set(email, user);
      return { user: publicUser(user), session: issueSession(user), requiresEmailConfirmation: false };
    },

    async signIn({ email, password }) {
      const user = accounts.get(email);
      if (!user || user.password !== password) {
        const err = new Error('Invalid login credentials');
        err.code = 'INVALID_CREDENTIALS';
        err.statusCode = 401;
        throw err;
      }
      return { user: publicUser(user), session: issueSession(user) };
    },

    async refresh(refreshToken) {
      const userId = refreshTokens.get(refreshToken);
      if (!userId) {
        const err = new Error('Invalid Refresh Token');
        err.code = 'INVALID_SESSION';
        err.statusCode = 401;
        throw err;
      }
      const user = [...accounts.values()].find((a) => a.id === userId);
      return { user: publicUser(user), session: issueSession(user) };
    },

    async getUser(accessToken) {
      if (typeof accessToken !== 'string' || !accessToken.startsWith('test-')) return null;
      if (revoked.has(accessToken)) return null;

      // Tokens issued by signup/login/refresh are tracked explicitly.
      if (accessTokens.has(accessToken)) {
        const issuedUserId = accessTokens.get(accessToken);
        const issuedAccount = [...accounts.values()].find((a) => a.id === issuedUserId);
        return issuedAccount
          ? publicUser(issuedAccount)
          : { id: issuedUserId, email: null, emailConfirmedAt: null };
      }

      // Tests may also address an identity directly: `test-<uuid>`.
      const userId = accessToken.slice('test-'.length);
      if (!userId || userId.startsWith('expired-')) return null;
      const account = [...accounts.values()].find((a) => a.id === userId);
      if (account) return publicUser(account);
      // Tokens for identities created directly by tests still verify.
      return userId.includes('-') ? { id: userId, email: null, emailConfirmedAt: null } : null;
    },

    async signOut(accessToken) {
      if (accessToken) revoked.add(accessToken);
    },
  };
}
