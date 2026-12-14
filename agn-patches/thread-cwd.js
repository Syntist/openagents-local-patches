'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root =
  process.env.OPENAGENTS_LAUNCHER_DIR ||
  path.join(os.homedir(), '.openagents/nodejs/node_modules/@openagents-org/agent-launcher');

fs.copyFileSync(
  path.join(__dirname, 'thread-cwd-module.js'),
  path.join(root, 'src/thread-cwd.js')
);

const targets = [
  { file: path.join(root, 'src/adapters/antigravity.js'), cls: 'AntigravityAdapter' },
  { file: path.join(root, 'src/adapters/codex.js'), cls: 'CodexAdapter' },
];

for (const { file, cls } of targets) {
  let src = fs.readFileSync(file, 'utf8');
  const hook = `require('../thread-cwd').install(${cls});`;
  const marker = `module.exports = ${cls};`;
  if (!src.includes(marker)) {
    throw new Error(`Unexpected adapter format in ${file} (missing "${marker}")`);
  }
  if (!src.includes(hook)) {
    src = src.replace(marker, `${hook}\n${marker}`);
    fs.writeFileSync(file, src);
  }
  require(file);
}

console.log('[thread-cwd] Patched AntigravityAdapter and CodexAdapter successfully.');
