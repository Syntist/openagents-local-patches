'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const { AsyncLocalStorage } = require('node:async_hooks');
const turn = new AsyncLocalStorage();
const workspace = 'b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46';
const activeFile = path.join(os.homedir(), '.openagents', 'quota', 'agy-active.json');

function recordActive(agent, channel, selection) {
  if (!agent || !channel || !selection?.model) return;
  try {
    let data = {};
    try { data = JSON.parse(fs.readFileSync(activeFile, 'utf8')) || {}; } catch {}
    data[`${agent}:${channel}`] = {
      model: selection.model,
      model_source: selection.model_source || 'auto',
      updated_at: Date.now(),
    };
    fs.mkdirSync(path.dirname(activeFile), { recursive: true });
    fs.writeFileSync(activeFile, JSON.stringify(data));
  } catch {}
}

function choose(groups, ids) {
  for (const [name, prefix, preferred] of [
    [/^gemini/i, 'gemini-', 'gemini-4-neon-medium'],
    [/claude/i, 'claude-', 'claude-sonnet-5-5-medium']
  ]) {
    const buckets = groups.find(g => name.test(g.name))?.buckets;
    if (!buckets?.length || !buckets.every(b => b.remaining_fraction > 0)) continue;
    const candidates = ids.filter(id => id.startsWith(prefix));
    const model = candidates.includes(preferred) ? preferred :
      candidates.find(id => id.endsWith('-medium')) || candidates[0];
    if (model) return model;
  }
  throw Error('No automatic model has confirmed quota. Check Usage and quota or select a model.');
}
async function select(adapter) {
  const explicit = String(adapter.workspaceModel || '').trim();
  if (explicit) return {model: explicit, model_source:'workspace'};
  const bin = adapter._findAgyBinary();
  const options = {env:adapter.agentEnv || process.env, timeout:12000, maxBuffer:2097152};
  let groups, ids;
  try {
    const [usage, models] = await Promise.all([exec(bin,['usage','--json'],options),exec(bin,['models'],options)]);
    groups = JSON.parse(usage.stdout).command.data.groups;
    ids = require('./antigravity-models').parseAntigravityModels(models.stdout).map(m => m.id);
    if (!Array.isArray(groups) || !ids.length) throw Error();
  } catch {
    throw Error('Automatic selection could not read Antigravity limits or models. Retry or select a model.');
  }
  return {model:choose(groups,ids), model_source:'auto'};
}
function withEffort(selection) {
  if (!selection?.model) return selection;
  const m = String(selection.model).match(/[-(](low|medium|high|xhigh|max|minimal)\)?$/i);
  if (!m) return selection;
  return { ...selection, reasoning_effort: m[1].toLowerCase(), effort_source: selection.model_source || 'auto' };
}
function install(Adapter) {
  const p = Adapter.prototype;
  const handle = p._handleMessage, label = p.modelLabel, meta = p.modelMeta;
  p._handleMessage = async function(msg) {
    if (this.workspaceId !== workspace) return handle.call(this,msg);
    const channel = msg.sessionId || this.channelName;
    let selection;
    try { selection = withEffort(await select(this)); }
    catch (e) { return this.sendError(channel,e.message); }
    recordActive(this.agentName, channel, selection);
    return turn.run(selection, () => handle.call(this,msg));
  };
  p.modelLabel = function() { return turn.getStore()?.model || label.call(this); };
  p.modelMeta = function() {
    const store = turn.getStore();
    if (store?.model) return { ...store };
    return typeof meta === 'function' ? meta.call(this) : {};
  };
}
module.exports = {install,select,choose,current:()=>turn.getStore()?.model};
