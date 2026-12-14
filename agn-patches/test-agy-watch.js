const { monitor, hasWorker, workerKind } = require('./agy-watch-module');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');

// 1. Active oa-subagent keeps watchdog alive indefinitely
let time = 0, active = true, stops = 0, messages = [];
const w = monitor({ pid: 42 }, s => messages.push(s), () => stops++, () => active, () => time);
w.stderr('root agent idle; waiting for 2 background task(s)');
for (time = 15000; time <= 3600000; time += 15000) w.tick();
assert.equal(stops, 0);
assert.match(messages[0], /Waiting for subagents/);
active = false; w.tick();
time += 299999; w.tick(); assert.equal(stops, 0);
time++; w.tick(); w.tick(); assert.equal(stops, 1); assert.match(w.error, /5 minutes/);

// 2. Active background command ('task') keeps watchdog alive indefinitely and reports background task status
let taskActive = 'task', taskMsgs = [];
const t = monitor({ pid: 43 }, s => taskMsgs.push(s), () => stops++, () => taskActive, () => time);
for (let i = 0; i < 60; i++) { time += 15000; t.tick(); }
assert.equal(stops, 1);
assert.match(taskMsgs[0], /Waiting for background task/);
taskActive = ''; time += 15000; t.tick();
assert.match(taskMsgs[taskMsgs.length - 1], /Background task finished/);

// 3. Trailing stdout reset() within 2s of stderr "root agent idle" does NOT wipe native 30m grace
const x = monitor({}, () => {}, () => stops++, () => '', () => time);
x.stderr('root agent idle; waiting for 1 background task(s) to finish');
time += 50; x.reset(); // trailing stdout event from same turn
time += 301000; x.tick(); assert.equal(stops, 1); // still alive past 5m!
time += 1500000; x.tick(); assert.equal(stops, 2); assert.match(x.error, /30 minutes/);

// 4. Real /proc checks: oa-subagent -> 'subagent', normal child -> 'task', none -> ''
const sub = spawn('python3', ['-', 'oa-subagent', 'run']);
sub.once('spawn', () => {
  try {
    assert.equal(workerKind(process.pid), 'subagent');
    assert.equal(hasWorker(process.pid), true);
    assert.equal(hasWorker(sub.pid), false);
  } finally {
    sub.kill();
  }
});
sub.once('exit', () => {
  assert.equal(hasWorker(process.pid), false);
  const bg = spawn('sleep', ['10']);
  bg.once('spawn', () => {
    try {
      assert.equal(workerKind(process.pid), 'task');
      assert.equal(hasWorker(process.pid), true);
    } finally {
      bg.kill();
    }
  });
  bg.once('exit', () => {
    assert.equal(workerKind(process.pid), '');
    assert.equal(hasWorker(process.pid), false);
    console.log('watchdog tests passed');
  });
});
