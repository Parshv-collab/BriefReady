import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

const PRODUCTION_ORIGIN = 'https://briefready-forntend.onrender.com';
const LOCAL_ORIGIN = 'http://localhost:5173';

async function startTestServer() {
  const app = createApp({});
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function requestHealth(baseUrl, { origin, method = 'GET' } = {}) {
  const init = { method };
  if (method === 'OPTIONS') {
    init.headers = { origin, 'access-control-request-method': 'GET' };
  } else if (origin) {
    init.headers = { origin };
  }
  const res = await fetch(`${baseUrl}/api/health`, init);
  const headers = {};
  for (const [key, value] of res.headers.entries()) {
    headers[key] = value;
  }
  return { status: res.status, headers };
}

test('CORS allows the production frontend origin (FRONTEND_URL)', async () => {
  process.env.FRONTEND_URL = PRODUCTION_ORIGIN;
  const srv = await startTestServer();
  try {
    const { status, headers } = await requestHealth(srv.baseUrl, { origin: PRODUCTION_ORIGIN });
    assert.equal(status, 200);
    assert.equal(headers['access-control-allow-origin'], PRODUCTION_ORIGIN);
  } finally {
    await srv.close();
    delete process.env.FRONTEND_URL;
  }
});

test('CORS keeps localhost:5173 allowed for local development', async () => {
  delete process.env.FRONTEND_URL;
  const srv = await startTestServer();
  try {
    const { status, headers } = await requestHealth(srv.baseUrl, { origin: LOCAL_ORIGIN });
    assert.equal(status, 200);
    assert.equal(headers['access-control-allow-origin'], LOCAL_ORIGIN);
  } finally {
    await srv.close();
  }
});

test('CORS blocks unknown origins (no Access-Control-Allow-Origin header)', async () => {
  process.env.FRONTEND_URL = PRODUCTION_ORIGIN;
  const srv = await startTestServer();
  try {
    const { status, headers } = await requestHealth(srv.baseUrl, { origin: 'https://evil.example' });
    assert.equal(status, 200);
    assert.equal(headers['access-control-allow-origin'], undefined);
  } finally {
    await srv.close();
    delete process.env.FRONTEND_URL;
  }
});

test('OPTIONS preflight from the production origin is handled with correct CORS headers', async () => {
  process.env.FRONTEND_URL = PRODUCTION_ORIGIN;
  const srv = await startTestServer();
  try {
    const { status, headers } = await requestHealth(srv.baseUrl, {
      origin: PRODUCTION_ORIGIN,
      method: 'OPTIONS',
    });
    assert.equal(status, 204);
    assert.equal(headers['access-control-allow-origin'], PRODUCTION_ORIGIN);
    assert.ok(headers['access-control-allow-methods']);
  } finally {
    await srv.close();
    delete process.env.FRONTEND_URL;
  }
});

test('The production frontend origin is allowed even without FRONTEND_URL configured', async () => {
  delete process.env.FRONTEND_URL;
  const srv = await startTestServer();
  try {
    const { status, headers } = await requestHealth(srv.baseUrl, { origin: PRODUCTION_ORIGIN });
    assert.equal(status, 200);
    assert.equal(headers['access-control-allow-origin'], PRODUCTION_ORIGIN);
  } finally {
    await srv.close();
  }
});
