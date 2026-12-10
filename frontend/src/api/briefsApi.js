import { getApiBaseUrl } from "./apiConfig.js";
import { clearSession, getAccessToken, getStoredUser } from "./authApi.js";

const INTERVIEW_LINKS_PREFIX = "briefready_interview_links";

/**
 * Interview link cache is scoped to the signed-in account so one freelancer's
 * cached client links are never shown to another account in the same browser.
 */
function interviewLinksKey() {
  const userId = getStoredUser()?.id;
  return `${INTERVIEW_LINKS_PREFIX}:${userId ?? "anonymous"}`;
}

export function saveInterviewUrlForBrief(briefId, interviewUrl) {
  try {
    const key = interviewLinksKey();
    const raw = window.localStorage.getItem(key);
    const map = raw ? JSON.parse(raw) : {};
    map[briefId] = interviewUrl;
    window.localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedInterviewUrlForBrief(briefId) {
  try {
    const raw = window.localStorage.getItem(interviewLinksKey());
    const map = raw ? JSON.parse(raw) : {};
    return map[briefId] || null;
  } catch {
    return null;
  }
}

function formatFriendlyError(status, code, fallbackMessage) {
  if (
    code === "AUTH_REQUIRED" ||
    code === "INVALID_SESSION" ||
    status === 401
  ) {
    return "Your session has expired. Please sign in again.";
  }
  if (code === "INTERVIEW_EXPIRED") {
    return "This client interview link has expired. Please ask your project lead for a new link.";
  }
  if (code === "INTERVIEW_REVOKED") {
    return "This client interview link is no longer active because a newer link was issued.";
  }
  if (code === "INTERVIEW_ALREADY_FINISHED") {
    return "This interview has already been completed.";
  }
  if (
    code === "INVALID_INTERVIEW_TOKEN" ||
    (status === 404 && code === "INTERVIEW_NOT_FOUND")
  ) {
    return "This interview link is invalid or could not be found.";
  }
  if (
    status === 409 ||
    code === "BRIEF_VERSION_CONFLICT" ||
    code === "INTERVIEW_VERSION_CONFLICT"
  ) {
    return "This record was updated elsewhere. Please reload the latest version before continuing.";
  }
  if (status === 503 && code === "AI_NOT_CONFIGURED") {
    return "AI analysis is not configured on the server yet. Please add NVIDIA NIM credentials.";
  }
  if (status === 503 && code === "DB_NOT_CONFIGURED") {
    return "Database storage is not configured on the server yet. Please add Supabase credentials.";
  }
  if (status === 504 || code === "AI_TIMEOUT") {
    return "The AI service took too long to respond. Your input was preserved—please try again.";
  }
  if (status >= 500) {
    return "A server error occurred while processing your request. Please try again.";
  }
  return fallbackMessage || `Request failed (${status})`;
}

async function apiRequest(
  path,
  { method = "GET", body, requiresToken = true, extraHeaders = {} } = {},
) {
  const headers = {
    "Content-Type": "application/json",
    ...extraHeaders,
  };

  if (requiresToken) {
    const accessToken = await getAccessToken();
    if (!accessToken) {
      const err = new Error("Please sign in to continue.");
      err.status = 401;
      err.code = "AUTH_REQUIRED";
      throw err;
    }
    headers.Authorization = `Bearer ${accessToken}`;
  }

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

  const payload = await response.json().catch(() => ({}));

  if (response.status === 401) {
    // The stored session is no longer valid: drop it so the UI returns to sign-in.
    clearSession();
  }

  if (!response.ok) {
    const code = payload.error || "REQUEST_FAILED";
    const err = new Error(
      formatFriendlyError(response.status, code, payload.message),
    );
    err.status = response.status;
    err.code = code;
    err.details = payload.details;
    throw err;
  }

  return payload;
}

export function checkHealth() {
  return apiRequest("/api/health", { requiresToken: false });
}

export function analyzeRequest({
  originalRequest,
  intakeContext,
  clientLabel,
}) {
  return apiRequest("/api/analyze", {
    method: "POST",
    body: { originalRequest, intakeContext, clientLabel },
  });
}

export function listBriefs() {
  return apiRequest("/api/briefs");
}

export function getDashboard() {
  return apiRequest("/api/dashboard");
}

export function getBrief(id) {
  return apiRequest(`/api/briefs/${id}`);
}

export function patchBrief(id, updates) {
  return apiRequest(`/api/briefs/${id}`, {
    method: "PATCH",
    body: updates,
  });
}

export function submitClarifications(id, answers, expectedVersion) {
  const body = { answers };
  if (expectedVersion !== undefined) {
    body.expectedVersion = expectedVersion;
  }
  return apiRequest(`/api/briefs/${id}/clarifications`, {
    method: "POST",
    body,
  });
}

// Freelancer interview management
export function createInterviewSession(briefId, options = {}) {
  return apiRequest(`/api/briefs/${briefId}/interview`, {
    method: "POST",
    body: options,
  });
}

export function getInterviewSession(briefId) {
  return apiRequest(`/api/briefs/${briefId}/interview`);
}

export function rejectInterviewSuggestion(briefId, rejectedKey) {
  return apiRequest(`/api/briefs/${briefId}/interview`, {
    method: "PATCH",
    body: { rejectedKey },
  });
}

// Public client interview endpoints (no workspace token)
export function getPublicInterview(token) {
  return apiRequest(`/api/interview/${encodeURIComponent(token)}`, {
    requiresToken: false,
  });
}

export function submitPublicInterviewAnswer(
  token,
  { expectedVersion, answer, idempotencyKey },
) {
  return apiRequest(`/api/interview/${encodeURIComponent(token)}/answer`, {
    method: "POST",
    requiresToken: false,
    extraHeaders: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
    body: {
      expectedVersion,
      answer,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
  });
}
