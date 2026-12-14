#!/usr/bin/env node
'use strict';
// Idempotent: make parseCodexModels include hidden models (visibility != 'list').
const fs = require('fs'), path = require('path');
const dir = process.env.OPENAGENTS_LAUNCHER_DIR || '/home/syntist/.openagents/nodejs/node_modules/@openagents-org/agent-launcher';
const f = path.join(dir, 'src', 'cli-models.js');
let s = fs.readFileSync(f, 'utf8');
const from = "m.slug.trim() && m.visibility === 'list')";
if (s.includes(from)) {
  fs.writeFileSync(f, s.replace(from, "m.slug.trim())"), 'utf8');
  console.log('[patched] codex: showing hidden models');
} else console.log('[ok] codex hidden-model filter already removed or upstream changed');
require(f);
