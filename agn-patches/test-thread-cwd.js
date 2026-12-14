'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { install } = require('./thread-cwd-module');

async function main() {
  const tmpA = fs.mkdtempSync(path.join(os.tmpdir(), 'thread-cwd-a-'));
  const tmpB = fs.mkdtempSync(path.join(os.tmpdir(), 'thread-cwd-b-'));
  const defaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thread-cwd-def-'));

  try {
    const dirs = { 'ch-a': tmpA, 'ch-b': tmpB, 'ch-default': null };
    const seen = [];
    const errors = [];

    class FakeAdapter {
      constructor() {
        this.workspaceId = 'ws-1';
        this.token = 'tok';
        this.channelName = 'ch-default';
        this.workingDir = defaultDir;
        this._channelConversations = { 'ch-a': 'conv-1' };
        this._channelThreads = { 'ch-a': 'thr-1' };
        this.saved = 0;
        this.client = {
          getSession: async (_ws, ch) => ({ workingDir: dirs[ch] ?? null }),
        };
      }
      _saveSessions() { this.saved++; }
      async sendError(ch, msg) { errors.push({ ch, msg }); }
      async _handleMessage(msg) {
        await new Promise((r) => setTimeout(r, msg.delay || 10));
        seen.push({ ch: msg.sessionId, cwd: this.workingDir, conv: this._channelConversations[msg.sessionId] });
      }
    }

    install(FakeAdapter);
    const adapter = new FakeAdapter();

    // Run two channels concurrently — verify AsyncLocalStorage isolates cwd per turn
    await Promise.all([
      adapter._handleMessage({ sessionId: 'ch-a', delay: 30 }),
      adapter._handleMessage({ sessionId: 'ch-b', delay: 5 }),
      adapter._handleMessage({ sessionId: 'ch-default', delay: 15 }),
    ]);

    assert.strictEqual(seen.find((x) => x.ch === 'ch-a').cwd, tmpA);
    assert.strictEqual(seen.find((x) => x.ch === 'ch-b').cwd, tmpB);
    assert.strictEqual(seen.find((x) => x.ch === 'ch-default').cwd, defaultDir);
    assert.strictEqual(seen.find((x) => x.ch === 'ch-a').conv, 'conv-1');

    // Change ch-a folder -> should reset conversation/thread session and use new folder
    dirs['ch-a'] = tmpB;
    seen.length = 0;
    await adapter._handleMessage({ sessionId: 'ch-a' });
    assert.strictEqual(seen[0].cwd, tmpB);
    assert.strictEqual(seen[0].conv, undefined);
    assert.strictEqual(adapter._channelThreads['ch-a'], undefined);
    assert.strictEqual(adapter.saved, 1);

    // Missing folder -> should report error and not run _handleMessage
    dirs['ch-a'] = '/nonexistent/thread-cwd-missing-dir';
    seen.length = 0;
    await adapter._handleMessage({ sessionId: 'ch-a' });
    assert.strictEqual(seen.length, 0);
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0].msg, /does not exist/);

    console.log('ALL THREAD-CWD TESTS PASSED');
  } finally {
    fs.rmSync(tmpA, { recursive: true, force: true });
    fs.rmSync(tmpB, { recursive: true, force: true });
    fs.rmSync(defaultDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
