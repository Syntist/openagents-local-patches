#!/usr/bin/env node
'use strict';

/**
 * Idempotent, upstream-compatible patcher that attaches the standalone
 * `antigravity-models` module to @openagents-org/agent-launcher.
 *
 * Safe to re-run after `agn update`:
 * - Skips hooks if upstream has already added native support.
 * - Uses minimal 1-line module imports/hooks so upstream refactors rarely conflict.
 * - Verifies `require()` of all touched modules at the end.
 */

const fs = require('fs');
const path = require('path');

const LAUNCHER_DIR = process.env.OPENAGENTS_LAUNCHER_DIR ||
  '/home/syntist/.openagents/nodejs/node_modules/@openagents-org/agent-launcher';
const MODULE_SRC = path.join(__dirname, 'antigravity-models-module.js');
const MODULE_DEST = path.join(LAUNCHER_DIR, 'src', 'antigravity-models.js');

const DRY_RUN = process.argv.includes('--dry-run');

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function writeIfChanged(filePath, next, label) {
  const prev = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (prev === next) {
    console.log(`[ok] ${label}: already up to date`);
    return false;
  }
  if (!DRY_RUN) {
    fs.writeFileSync(filePath, next, 'utf8');
  }
  console.log(`[patched] ${label}${DRY_RUN ? ' (dry-run)' : ''}`);
  return true;
}

function installModule() {
  const content = readText(MODULE_SRC);
  return writeIfChanged(MODULE_DEST, content, 'src/antigravity-models.js');
}

function patchCliModels() {
  const filePath = path.join(LAUNCHER_DIR, 'src', 'cli-models.js');
  let src = readText(filePath);

  if (src.includes("require('./antigravity-models')")) {
    console.log('[ok] src/cli-models.js: already hooked to ./antigravity-models');
    return false;
  }

  // Check if LISTERS already has an `antigravity` entry (upstream native or prior inline patch).
  const listersMatch = src.match(/const\s+LISTERS\s*=\s*\{/);
  if (!listersMatch) {
    throw new Error('Could not find `const LISTERS = {` in src/cli-models.js');
  }

  const afterListers = src.slice(listersMatch.index);
  const listersEndIdx = afterListers.indexOf('\n};');
  const listersBlock = listersEndIdx >= 0 ? afterListers.slice(0, listersEndIdx) : afterListers;
  if (/\bantigravity\s*:/.test(listersBlock)) {
    console.log('[ok] src/cli-models.js: LISTERS.antigravity already present (skipping)');
    return false;
  }

  // Add require near the top (after 'use strict'; or existing requires).
  if (src.includes("'use strict';")) {
    src = src.replace(
      "'use strict';",
      "'use strict';\n\nconst { ANTIGRAVITY_LISTER } = require('./antigravity-models');"
    );
  } else {
    src = `const { ANTIGRAVITY_LISTER } = require('./antigravity-models');\n${src}`;
  }

  // Insert right after `const LISTERS = {` so it does not depend on other entries.
  src = src.replace(
    /const\s+LISTERS\s*=\s*\{/,
    'const LISTERS = {\n  antigravity: ANTIGRAVITY_LISTER,'
  );

  return writeIfChanged(filePath, src, 'src/cli-models.js');
}

function patchAntigravityAdapter() {
  const filePath = path.join(LAUNCHER_DIR, 'src', 'adapters', 'antigravity.js');
  let src = readText(filePath);

  if (src.includes('resolveAntigravityModel')) {
    console.log('[ok] src/adapters/antigravity.js: already hooked to resolveAntigravityModel');
    return false;
  }

  // If upstream (or an earlier patch) already reads `this.workspaceModel`, keep it.
  if (src.includes('this.workspaceModel')) {
    console.log('[ok] src/adapters/antigravity.js: this.workspaceModel already present (skipping)');
    return false;
  }

  // Match upstream's `const model = (env.ANTIGRAVITY_MODEL || env.AGY_MODEL || '').trim();`
  const modelRe = /const\s+model\s*=\s*\(env\.ANTIGRAVITY_MODEL\s*\|\|\s*env\.AGY_MODEL\s*\|\|\s*''\)\.trim\(\);/;
  if (!modelRe.test(src)) {
    throw new Error('Could not find model resolution line in src/adapters/antigravity.js');
  }

  if (src.includes("'use strict';")) {
    src = src.replace(
      "'use strict';",
      "'use strict';\n\nconst { resolveAntigravityModel } = require('../antigravity-models');"
    );
  } else {
    src = `const { resolveAntigravityModel } = require('../antigravity-models');\n${src}`;
  }

  src = src.replace(modelRe, 'const model = resolveAntigravityModel(this.workspaceModel, env);');
  return writeIfChanged(filePath, src, 'src/adapters/antigravity.js');
}

function patchDaemon() {
  const filePath = path.join(LAUNCHER_DIR, 'src', 'daemon.js');
  let src = readText(filePath);

  // Add antigravity: 'ANTIGRAVITY_MODEL' to any nativeVar lookup map that has claude + gemini.
  const mapRe = /\{\s*claude:\s*'ANTHROPIC_MODEL',\s*gemini:\s*'GEMINI_MODEL'\s*\}/g;
  if (!mapRe.test(src)) {
    if (src.includes("antigravity: 'ANTIGRAVITY_MODEL'") || src.includes('antigravity: ANTIGRAVITY_NATIVE_MODEL_VAR')) {
      console.log('[ok] src/daemon.js: antigravity native model var already present');
      return false;
    }
    console.log('[warn] src/daemon.js: nativeVar map pattern not found (relying on registry resolve_env)');
    return false;
  }

  src = src.replace(
    mapRe,
    "{ claude: 'ANTHROPIC_MODEL', gemini: 'GEMINI_MODEL', antigravity: 'ANTIGRAVITY_MODEL' }"
  );
  return writeIfChanged(filePath, src, 'src/daemon.js');
}

function findAntigravityEntry(registry) {
  if (!registry || typeof registry !== 'object') return null;
  if (Array.isArray(registry)) {
    return registry.find((a) => a && a.name === 'antigravity') || null;
  }
  if (Array.isArray(registry.agents)) {
    return registry.agents.find((a) => a && a.name === 'antigravity') || null;
  }
  if (registry.agents && typeof registry.agents === 'object' && registry.agents.antigravity) {
    return registry.agents.antigravity;
  }
  if (registry.antigravity && typeof registry.antigravity === 'object') {
    return registry.antigravity;
  }
  return null;
}

function patchRegistry() {
  const filePath = path.join(LAUNCHER_DIR, 'registry.json');
  const raw = readText(filePath);
  const registry = JSON.parse(raw);
  const entry = findAntigravityEntry(registry);
  if (!entry) {
    throw new Error('Could not find antigravity entry in registry.json');
  }

  let changed = false;
  if (entry.workspace_model !== true) {
    entry.workspace_model = true;
    changed = true;
  }

  if (!entry.resolve_env || typeof entry.resolve_env !== 'object') {
    entry.resolve_env = { rules: [] };
    changed = true;
  }
  if (!Array.isArray(entry.resolve_env.rules)) {
    entry.resolve_env.rules = [];
    changed = true;
  }
  const hasModelRule = entry.resolve_env.rules.some(
    (r) => r && r.from === 'LLM_MODEL' && r.to === 'ANTIGRAVITY_MODEL'
  );
  if (!hasModelRule) {
    entry.resolve_env.rules.push({ from: 'LLM_MODEL', to: 'ANTIGRAVITY_MODEL' });
    changed = true;
  }

  if (!changed) {
    console.log('[ok] registry.json: antigravity already configured');
    return false;
  }

  const next = `${JSON.stringify(registry, null, 2)}\n`;
  return writeIfChanged(filePath, next, 'registry.json');
}

function verifyModules() {
  if (DRY_RUN) return;
  require(path.join(LAUNCHER_DIR, 'src', 'antigravity-models.js'));
  require(path.join(LAUNCHER_DIR, 'src', 'cli-models.js'));
  require(path.join(LAUNCHER_DIR, 'src', 'adapters', 'antigravity.js'));
  require(path.join(LAUNCHER_DIR, 'src', 'daemon.js'));
  console.log('[ok] verified: all patched modules load cleanly');
}

function main() {
  if (!fs.existsSync(LAUNCHER_DIR)) {
    throw new Error(`Launcher directory not found: ${LAUNCHER_DIR}`);
  }
  installModule();
  patchCliModels();
  patchAntigravityAdapter();
  patchDaemon();
  patchRegistry();
  verifyModules();
}

main();
