import { getApiBaseUrl } from "./apiConfig.js";

const SESSION_KEY = "briefready_session";

let overrideBackend = null;
let cachedSession = null;
const listeners = new Set();

function storage() {
  try {
    return globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
}

function normalizeSession(payload) {
  const session = payload?.session;
  if (!session?.accessToken) return null;
  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken ?? null,
    expiresAt: session.expiresAt ?? null,
    user: payload.user ?? null,
  };
}

function readStoredSession() {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.accessToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredSession(next) {
  const store = storage();
  if (!store) return;
  try {
    if (next) store.setItem(SESSION_KEY, JSON.stringify(next));
    else store.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage quota failures; the in-memory session still works.
  }
}

function emit() {
  for (const listener of listeners) {
    try {
      listener(getStoredSession());
    } catch {
      // A listener must never break authentication state handling.
    }
  }
}

function persist(next) {
  cachedSession = next;
  writeStoredSession(next);
  emit();
  return next;
}

function friendlyAuthError(code, status, fallback) {
  if (code === "EMAIL_TAKEN")
    return "An account with this email already exists. Please sign in instead.";
  if (code === "INVALID_CREDENTIALS") return "Email or password is incorrect.";
  if (code === "EMAIL_NOT_CONFIRMED")
    return "Please confirm your email address before signing in.";
  if (code === "WEAK_PASSWORD")
    return "Password is too weak. Use at least 8 characters.";
  if (code === "AUTH_RATE_LIMITED")
    return "Too many attempts. Please wait a minute and try again.";
  if (code === "INVALID_SESSION" || status === 401) {
    return "Your session is invalid or has expired. Please sign in again.";
  }
  if (code === "AUTH_NOT_CONFIGURED") {
    return "Authentication is not configured on the server yet. Please add Supabase credentials.";
  }
  if (status >= 500) return "A server error occurred. Please try again.";
  return fallback || "Authentication request failed.";
}

async function httpRequest(path, { method = "GET", body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error(
      "Unable to reach the BriefReady server. Please check your connection and confirm the backend is running.",
    );
    err.status = 0;
    err.code = "NETWORK_ERROR";
    throw err;
  }

  const payload =
    response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = payload.error || "AUTH_FAILED";
    const err = new Error(
      friendlyAuthError(code, response.status, payload.message),
    );
    err.status = response.status;
    err.code = code;
    throw err;
  }
  return payload;
}

const httpBackend = {
  signUp: ({ email, password }) =>
    httpRequest("/api/auth/signup", {
      method: "POST",
      body: { email, password },
    }),
  signIn: ({ email, password }) =>
    httpRequest("/api/auth/login", {
      method: "POST",
      body: { email, password },
    }),
  verify: (token) => httpRequest("/api/auth/session", { token }),
  refresh: (refreshToken) =>
    httpRequest("/api/auth/refresh", {
      method: "POST",
      body: { refreshToken },
    }),
  signOut: (token) =>
    httpRequest("/api/auth/logout", { method: "POST", token }),
};

function getBackend() {
  return overrideBackend ?? httpBackend;
}

function isExpiring(session) {
  if (!session?.expiresAt) return false;
  return session.expiresAt * 1000 - Date.now() <= 60 * 1000;
}

/** Test-only hook: substitute the HTTP transport. */
export function configureAuthBackend(next) {
  overrideBackend = next;
  cachedSession = null;
}

export function resetAuthBackend() {
  overrideBackend = null;
  cachedSession = null;
}

function getStoredSession() {
  // With a storage available, storage is the single source of truth so a
  // cleared or replaced session (sign-out, other tab) is always honoured.
  if (!storage()) return cachedSession;
  cachedSession = readStoredSession();
  return cachedSession;
}

export function getStoredUser() {
  return getStoredSession()?.user ?? null;
}

export function clearSession() {
  return persist(null);
}

export function onAuthChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function signUp({ email, password }) {
  const data = await getBackend().signUp({ email, password });
  if (data?.session) persist(normalizeSession(data));
  return data;
}

export async function signIn({ email, password }) {
  const data = await getBackend().signIn({ email, password });
  const session = normalizeSession(data);
  if (!session) {
    const err = new Error(
      "Your session is invalid or has expired. Please sign in again.",
    );
    err.status = 401;
    err.code = "INVALID_SESSION";
    throw err;
  }
  persist(session);
  return data;
}

export async function signOut() {
  const current = getStoredSession();
  if (current?.accessToken) {
    try {
      await getBackend().signOut(current.accessToken);
    } catch {
      // The local session is discarded even when revocation cannot be reached.
    }
  }
  persist(null);
}

/**
 * Returns the current session, refreshing it when it is close to expiry.
 * Returns null when there is no usable session.
 */
export async function getCurrentSession() {
  const current = getStoredSession();
  if (!current) return null;

  if (!isExpiring(current)) return current;

  if (!current.refreshToken) {
    persist(null);
    return null;
  }

  try {
    const data = await getBackend().refresh(current.refreshToken);
    const next = normalizeSession(data);
    if (!next) {
      persist(null);
      return null;
    }
    return persist({ ...next, user: next.user ?? current.user });
  } catch {
    persist(null);
    return null;
  }
}

export async function getAccessToken() {
  const session = await getCurrentSession();
  return session?.accessToken ?? null;
}

/**
 * Verifies the stored session with the backend and returns the authenticated
 * user. Throws on network failure so the UI can distinguish "offline" from
 * "signed out".
 */
export async function validateSession() {
  const session = await getCurrentSession();
  if (!session) return null;
  try {
    const data = await getBackend().verify(session.accessToken);
    const user = data?.user ?? session.user ?? null;
    if (user && (!session.user || session.user.id !== user.id)) {
      persist({ ...session, user });
    }
    return user;
  } catch (err) {
    if (err.status === 401) {
      persist(null);
      return null;
    }
    throw err;
  }
}
