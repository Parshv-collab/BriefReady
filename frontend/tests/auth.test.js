import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../backend/src/app.js';
import { createTestAuthService } from '../../backend/tests/helpers/testAuth.js';
import {
  getAccessToken,
  getStoredUser,
  resetAuthBackend,
  signIn,
  signOut,
  signUp,
  validateSession,
} from '../src/api/authApi.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

async function startAuthServer() {
  const app = createApp({
    repository: {},
    authService: createTestAuthService(),
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  globalThis.__BRIEFREADY_API_BASE_URL__ = baseUrl;
  return { baseUrl, close: () => new Promise((resolve) => server.close(resolve)) };
}

function sessionKey(storage) {
  return storage.getItem('briefready_session');
}

test('Signup stores a persistent session and validateSession restores it', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  await signOut();
  const srv = await startAuthServer();
  try {
    const result = await signUp({ email: 'signup@example.com', password: 'sup3r-secret-pw' });
    assert.ok(result.session.accessToken);
    assert.ok(sessionKey(window.localStorage));

    const user = await validateSession();
    assert.equal(user.email, 'signup@example.com');
    assert.equal(getStoredUser().email, 'signup@example.com');
    assert.equal(await getAccessToken(), result.session.accessToken);
  } finally {
    await srv.close();
  }
});

test('Signup rejects a duplicate account and a weak password', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  await signOut();
  const srv = await startAuthServer();
  try {
    await signUp({ email: 'duplicate@example.com', password: 'sup3r-secret-pw' });

    await assert.rejects(
      () => signUp({ email: 'duplicate@example.com', password: 'another-secret' }),
      (err) => err.status === 409 && err.code === 'EMAIL_TAKEN' && /already exists/i.test(err.message)
    );
    await assert.rejects(
      () => signUp({ email: 'weak@example.com', password: 'short' }),
      (err) => err.status === 400 && err.code === 'INVALID_SIGNUP_INPUT'
    );
  } finally {
    await srv.close();
  }
});

test('Login accepts valid credentials and rejects invalid ones', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  await signOut();
  const srv = await startAuthServer();
  try {
    await signUp({ email: 'login@example.com', password: 'correct-password' });
    await signOut();
    assert.equal(sessionKey(window.localStorage), null);

    await assert.rejects(
      () => signIn({ email: 'login@example.com', password: 'wrong-password' }),
      (err) => err.status === 401 && err.code === 'INVALID_CREDENTIALS'
    );

    const result = await signIn({ email: 'login@example.com', password: 'correct-password' });
    assert.ok(result.session.accessToken);
    assert.ok(sessionKey(window.localStorage));
    assert.equal((await validateSession()).email, 'login@example.com');
  } finally {
    await srv.close();
  }
});

test('Logout clears the local session and revokes the token server-side', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  await signOut();
  const srv = await startAuthServer();
  try {
    const { session } = await signUp({ email: 'logout@example.com', password: 'sup3r-secret-pw' });
    await signOut();

    assert.equal(sessionKey(window.localStorage), null);
    assert.equal(getStoredUser(), null);
    assert.equal(await validateSession(), null);

    const res = await fetch(`${srv.baseUrl}/api/auth/session`, {
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    assert.equal(res.status, 401, 'the revoked token must no longer be accepted');
  } finally {
    await srv.close();
  }
});

test('Invalid and expired sessions are cleared instead of being trusted', async () => {
  const storage = createMemoryStorage();
  globalThis.window = { localStorage: storage };
  await signOut();
  const srv = await startAuthServer();
  try {
    // Invalid token: verification fails and the session is dropped.
    storage.setItem(
      'briefready_session',
      JSON.stringify({
        accessToken: 'garbage-token',
        refreshToken: null,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'unknown' },
      })
    );
    assert.equal(await validateSession(), null);
    assert.equal(sessionKey(storage), null);

    // Expired token with an unusable refresh token: dropped as well.
    storage.setItem(
      'briefready_session',
      JSON.stringify({
        accessToken: 'test-expired-user',
        refreshToken: 'not-a-real-refresh-token',
        expiresAt: Math.floor(Date.now() / 1000) - 10,
        user: { id: 'user' },
      })
    );
    assert.equal(await getAccessToken(), null);
    assert.equal(sessionKey(storage), null);

    // Expired token with a valid refresh token: transparently refreshed.
    const { session } = await signUp({ email: 'refresh@example.com', password: 'sup3r-secret-pw' });
    storage.setItem(
      'briefready_session',
      JSON.stringify({
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresAt: Math.floor(Date.now() / 1000) - 10,
        user: { id: 'refresh-user' },
      })
    );
    const refreshed = await getAccessToken();
    assert.ok(refreshed, 'a valid refresh token must produce a new access token');
    assert.notEqual(refreshed, null);
  } finally {
    resetAuthBackend();
    await srv.close();
  }
});
