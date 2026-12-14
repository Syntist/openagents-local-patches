'use strict';

/**
 * Standalone Antigravity (agy) model-selection module for @openagents-org/agent-launcher.
 *
 * Kept separate from upstream files so `agn update` can cleanly re-attach it
 * via /home/syntist/.openagents/patches/antigravity-models.js without merge conflicts.
 */

const { stripVTControlCharacters } = require('node:util');

const MAX_MODELS = 100;
const MAX_LABEL_LENGTH = 80;
const MODEL_ID_RE = /^[\w.:@/[\]-]{1,128}$/;
// Model ids from `agy models` start with an alphanumeric character and are
// separated from their human-readable label by >=2 spaces or a tab.
const MODEL_LINE_RE = /^([a-z0-9][\w.:@/[\]-]*)(?:(?:\t+|\s{2,})(.+))?$/i;

function cleanId(value) {
  const id = String(value == null ? '' : value).trim();
  return MODEL_ID_RE.test(id) ? id : null;
}

function cleanLabel(label, id) {
  const text = typeof label === 'string' ? label.trim() : '';
  return (text.slice(0, MAX_LABEL_LENGTH).trim()) || id;
}

/**
 * Parse `agy models` stdout into `{ id, label }[]`.
 * Ignores spinner frames, blank lines, and non-model error lines.
 */
function parseAntigravityModels(text) {
  const seen = new Map();
  for (const raw of stripVTControlCharacters(String(text || '')).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const match = line.match(MODEL_LINE_RE);
    if (!match) continue;
    const id = cleanId(match[1]);
    if (!id || seen.has(id)) continue;
    // Reject single-token words without a separator unless they look like a slug.
    if (!match[2] && !/[-.]/.test(id)) continue;
    seen.set(id, { id, label: cleanLabel(match[2], id) });
    if (seen.size >= MAX_MODELS) break;
  }
  return [...seen.values()];
}

const ANTIGRAVITY_LISTER = {
  args: ['models'],
  parse: parseAntigravityModels,
  timeoutMs: 30_000,
};

const ANTIGRAVITY_NATIVE_MODEL_VAR = 'ANTIGRAVITY_MODEL';

/**
 * Resolve the model for an Antigravity turn: workspace selection wins over
 * saved agent/type env vars (matching Codex/Claude/OpenWorker precedence).
 */
function resolveAntigravityModel(workspaceModel, env = process.env) {
  const safeEnv = env || {};
  return String(
    workspaceModel ||
    safeEnv.ANTIGRAVITY_MODEL ||
    safeEnv.AGY_MODEL ||
    safeEnv.LLM_MODEL ||
    ''
  ).trim();
}

module.exports = {
  parseAntigravityModels,
  ANTIGRAVITY_LISTER,
  ANTIGRAVITY_NATIVE_MODEL_VAR,
  resolveAntigravityModel,
};
