import { z } from 'zod';

export const AI_ENVELOPE_VERSION = 2;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const aiEnvelopeSchema = z
  .object({
    schemaVersion: z.number().int().min(1).max(100).optional().default(AI_ENVELOPE_VERSION),
    type: z.string().trim().min(1).max(100),
    payload: z.record(z.string(), z.unknown()),
  })
  .passthrough();

/**
 * Safely extracts unknown/extensible fields from an AI object while blocking
 * prototype-pollution keys and bounding total keys.
 */
export function extractSafeExtensions(obj, knownKeys, maxKeys = 25) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  const known = new Set(knownKeys);
  const extensions = {};
  let count = 0;

  for (const [key, value] of Object.entries(obj)) {
    if (known.has(key) || FORBIDDEN_KEYS.has(key)) continue;
    if (value === undefined) continue;
    if (count >= maxKeys) break;
    extensions[key] = value;
    count += 1;
  }

  return count > 0 ? extensions : undefined;
}

/**
 * Unwraps either a versioned core envelope ({ schemaVersion, type, payload })
 * or a legacy flat AI payload for backward compatibility.
 */
export function unwrapAiEnvelope(parsed, expectedType) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, error: 'AI output must be a JSON object.' };
  }

  const looksLikeEnvelope =
    Object.prototype.hasOwnProperty.call(parsed, 'payload') &&
    Object.prototype.hasOwnProperty.call(parsed, 'type');

  if (!looksLikeEnvelope) {
    return {
      valid: true,
      schemaVersion: 1,
      type: expectedType,
      payload: parsed,
      envelopeExtensions: undefined,
    };
  }

  const check = aiEnvelopeSchema.safeParse(parsed);
  if (!check.success) {
    return { valid: false, error: 'Invalid AI core envelope.', details: check.error.flatten() };
  }

  if (expectedType && check.data.type !== expectedType) {
    return {
      valid: false,
      error: `Unexpected AI envelope type "${check.data.type}" (expected "${expectedType}").`,
    };
  }

  const envelopeExtensions = extractSafeExtensions(check.data, [
    'schemaVersion',
    'type',
    'payload',
  ]);

  return {
    valid: true,
    schemaVersion: check.data.schemaVersion,
    type: check.data.type,
    payload: check.data.payload,
    envelopeExtensions,
  };
}
