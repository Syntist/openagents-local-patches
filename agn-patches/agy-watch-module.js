'use strict';
const fs = require('node:fs');

// Inspect live non-zombie descendants of this invocation, including children of Go threads.
// Returns 'subagent' for oa-subagent workers, 'task' for any other live child process, or ''.
function workerKind(pid) {
  if (!Number.isInteger(pid)) return '';
  const queue = [pid], seen = new Set();
  let foundTask = false;
  for (const id of queue) {
    if (seen.has(id)) continue;
    seen.add(id);
    const base = '/proc/' + id;
    try {
      if (id !== pid) {
        const stat = fs.readFileSync(base + '/stat', 'utf8');
        const rparen = stat.lastIndexOf(')');
        const state = rparen >= 0 ? stat.slice(rparen + 2, rparen + 3) : '';
        if (state === 'Z' || state === 'X') continue;
        const args = fs.readFileSync(base + '/cmdline', 'utf8').split('\0');
        if (args.slice(0, 3).some((a, i) => /(^|\/)oa-subagent$/.test(a) && args[i + 1] === 'run')) {
          return 'subagent';
        }
        if (args[0]) foundTask = true;
      }
      for (const tid of fs.readdirSync(base + '/task')) {
        try {
          const ids = fs.readFileSync(base + '/task/' + tid + '/children', 'utf8');
          queue.push(...ids.split(' ').filter(Boolean).map(Number));
        } catch {} // Thread finished during the scan.
      }
    } catch {} // Process already exited.
  }
  return foundTask ? 'task' : '';
}

function hasWorker(pid) {
  return Boolean(workerKind(pid));
}

function monitor(proc, report, stop, check = workerKind, now = Date.now) {
  let last = now(), lastReport = 0, waiting = '', native = false, nativeAt = 0, expired = '';
  function reset() {
    const time = now();
    last = time;
    waiting = '';
    lastReport = 0;
    // Ignore trailing stdout events emitted within 2s of stderr's "root agent idle; waiting for ... background task"
    if (native && time - nativeAt > 2000) native = false;
  }
  function tick() {
    if (expired || proc.exitCode != null || proc.signalCode != null) return;
    const time = now();
    if (time - last < 15000) return;
    const raw = check(proc.pid);
    const kind = raw === true ? 'subagent' : (raw || '');
    if (kind || native) {
      if (kind) { last = time; native = false; }
      const nextKind = kind || 'task';
      if (waiting !== nextKind || time - lastReport >= 60000) {
        report(nextKind === 'subagent' ? 'Waiting for subagents…' : 'Waiting for background task…');
        lastReport = time;
      }
      waiting = nextKind;
    } else if (waiting) {
      const prev = waiting;
      reset();
      report(prev === 'subagent' ? 'Subagents finished. Waiting for the orchestrator…' : 'Background task finished. Waiting for agent…');
      return;
    } else if (!lastReport && time - last >= 30000) {
      report('Processing...');
      lastReport = time;
    }
    if (time - last >= (native ? 1800000 : 300000)) {
      expired = native
        ? 'Antigravity timed out after 30 minutes waiting for background tasks without a live worker. Check the worker results before retrying.'
        : 'Antigravity timed out after 5 minutes without output or active tasks. Check progress before retrying.';
      stop();
    }
  }
  return {
    tick,
    reset,
    stderr(text) {
      if (/root agent idle; waiting for [1-9]\d* background task/.test(text)) {
        native = true;
        nativeAt = now();
        last = nativeAt;
      }
    },
    get error() { return expired; }
  };
}
module.exports = { monitor, hasWorker, workerKind };
