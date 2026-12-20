/**
 * Host-side tuning constants and on-disk paths.
 *
 * Values are the ones measured in the field (see docs/ISSUES-AND-IMPROVEMENTS.md
 * C6): a configurable 500-token default, an 8s hard stop, and a 400-character
 * prefix tail. The completion budget also covers reasoning tokens: 320 tokens
 * left no room for the answer when a model spent about 225-305 tokens thinking.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** This file lives at <package>/src/server/constants.js. */
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url))
export const PKG_DIR = path.dirname(path.dirname(SERVER_DIR))
export const DICTS_PATH = path.join(PKG_DIR, 'assets', 'builtin-dicts.json')
export const PACKS_DIR = path.join(PKG_DIR, 'packs')

export const ROUTE_PREFIX = '/super-vibe-bot/api'

/** One full sentence per call: the composer already has an IME for single words. */
export const PREDICT_MAX_PREFIX = 400
export const PREDICT_MAX_CHARS = 96
export const PREDICT_BODY_LIMIT = 16 * 1024
export const PREDICT_MAX_TOKENS = 500
export function predictionBudget(value) {
  return Number.isInteger(value) ? Math.max(64, Math.min(8192, value)) : PREDICT_MAX_TOKENS
}
export const PREDICT_TIMEOUT_MS = 8_000

/** Provider/model discovery cache lifetime. */
export const MODEL_CACHE_TTL_MS = 10 * 60_000
