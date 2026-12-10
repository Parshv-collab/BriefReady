#!/usr/bin/env node
/**
 * BriefReady one-command development startup.
 *
 *   npm run dev
 *
 * Starts the Express API and the Vite dev server together, prefixes their
 * output, reports configuration problems up front, and shuts both down when
 * this process receives Ctrl+C (or when either child exits unexpectedly).
 *
 * Node built-ins only: no extra runtime dependency for the startup path.
 */
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendDir = path.join(root, 'backend');
const frontendDir = path.join(root, 'frontend');

const API_DEFAULT_PORT = 3001;
const WEB_DEFAULT_PORT = 5173;

const supportsColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (supportsColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const apiTag = paint('36', '[api]');
const webTag = paint('35', '[web]');
const info = (message) => console.log(paint('32', '›'), message);
const warn = (message) => console.log(paint('33', '!'), message);
const fail = (message) => console.error(paint('31', '✖'), message);

function readEnvFile(file) {
  const values = {};
  if (!fs.existsSync(file)) return values;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    values[key] = value;
  }
  return values;
}

function isUsable(value) {
  return Boolean(value) && !String(value).startsWith('your_');
}

function portAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (err) => {
      resolve(err.code === 'EADDRINUSE' ? false : true);
    });
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

async function assertPortFree(port, label) {
  if (await portAvailable(port)) return;
  fail(`${label} port ${port} is already in use.`);
  fail(`Stop the process using port ${port}, or change the port in backend/.env / frontend/vite.config.js.`);
  process.exit(1);
}

function assertDependencies() {
  const missing = [];
  if (!fs.existsSync(path.join(backendDir, 'node_modules'))) missing.push('backend');
  if (!fs.existsSync(path.join(frontendDir, 'node_modules'))) missing.push('frontend');
  if (missing.length > 0) {
    fail(`Dependencies are not installed for: ${missing.join(', ')}.`);
    fail('Run: cd backend && npm install  &&  cd ../frontend && npm install');
    process.exit(1);
  }
}

function checkConfiguration(env) {
  const problems = [];
  if (!isUsable(env.SUPABASE_URL) || !isUsable(env.SUPABASE_SERVICE_ROLE_KEY)) {
    problems.push('Supabase database is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY). Brief and interview data will fail with 503 DB_NOT_CONFIGURED.');
  }
  if (!isUsable(env.SUPABASE_ANON_KEY)) {
    problems.push('Supabase Auth is not configured (SUPABASE_ANON_KEY). Sign-in and sign-up will fail with 503 AUTH_NOT_CONFIGURED.');
  }
  if (!isUsable(env.GEMINI_API_KEY) && !isUsable(env.NVIDIA_NIM_API_KEY)) {
    problems.push('No AI provider is configured. Analysis and interview endpoints will fail with 503 AI_NOT_CONFIGURED.');
  }
  if (problems.length === 0) {
    info('Environment configuration looks complete.');
    return;
  }
  warn('The application is starting, but some features will be unavailable:');
  for (const problem of problems) console.log('   -', problem);
  console.log('   See .env.example and SETUP_AND_DEPLOYMENT.md for the required variables.');
}

const children = new Set();
let shuttingDown = false;

function stopAll(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    terminate(child);
  }
  setTimeout(() => process.exit(code), 250);
}

function terminate(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-child.pid, 'SIGTERM');
    }
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      /* already gone */
    }
  }
}

function pipeWithPrefix(stream, tag, target) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${tag} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer) target.write(`${tag} ${buffer}\n`);
  });
}

function run(name, dir, args, tag) {
  const child = spawn('npm', args, {
    cwd: dir,
    env: process.env,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  children.add(child);
  pipeWithPrefix(child.stdout, tag, process.stdout);
  pipeWithPrefix(child.stderr, tag, process.stderr);

  child.on('exit', (code, signal) => {
    children.delete(child);
    if (shuttingDown) return;
    if (signal) {
      warn(`${name} stopped (${signal}). Shutting down the other service.`);
    } else if (code !== 0) {
      fail(`${name} exited with code ${code}. Shutting down the other service.`);
    } else {
      info(`${name} exited. Shutting down the other service.`);
    }
    stopAll(code ?? 0);
  });

  child.on('error', (err) => {
    fail(`Could not start ${name}: ${err.message}`);
    stopAll(1);
  });

  return child;
}

async function main() {
  console.log('');
  console.log(paint('1', 'BriefReady development environment'));
  console.log('');

  assertDependencies();

  const envFile = path.join(backendDir, '.env');
  if (!fs.existsSync(envFile)) {
    warn('backend/.env was not found. Copy .env.example to backend/.env and fill in the values.');
  }
  const env = readEnvFile(envFile);

  const apiPort = Number(env.PORT || API_DEFAULT_PORT);
  const webPort = WEB_DEFAULT_PORT;

  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) {
    fail(`backend/.env PORT is not a valid port: ${env.PORT}`);
    process.exit(1);
  }

  checkConfiguration(env);
  await assertPortFree(apiPort, 'API');
  await assertPortFree(webPort, 'Frontend');

  console.log('');
  info(`API      http://localhost:${apiPort}`);
  info(`Frontend http://localhost:${webPort}`);
  console.log('');

  run('API', backendDir, ['run', 'dev'], apiTag);
  run('Frontend', frontendDir, ['run', 'dev'], webTag);

  process.on('SIGINT', () => {
    console.log('');
    info('Stopping BriefReady…');
    stopAll(0);
  });
  process.on('SIGTERM', () => stopAll(0));
}

main().catch((err) => {
  fail(err?.message ?? String(err));
  stopAll(1);
});
