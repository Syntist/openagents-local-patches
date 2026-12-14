'use strict';
/**
 * Idempotent patch for @openagents-org/agent-launcher:
 * 1. BaseAdapter: adds generic `modelMeta()`, attaches it to `sendStatus()` and
 *    `sendResponse()`, and adds generic `sendSubagentEvent(channel, subagent)`.
 * 2. Antigravity, Codex, and Claude adapters: map native subagent tool calls
 *    into `this.sendSubagentEvent(...)`.
 *
 * Safe to re-run after every `agn update`.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.OPENAGENTS_LAUNCHER_DIR ||
  path.join(os.homedir(), '.openagents/nodejs/node_modules/@openagents-org/agent-launcher');

function patchFile(relPath, marker, applyFn) {
  const file = path.join(root, relPath);
  if (!fs.existsSync(file)) {
    console.warn(`[generic-subagent-protocol] skip missing ${relPath}`);
    return;
  }
  const orig = fs.readFileSync(file, 'utf8');
  if (orig.includes(marker)) {
    console.log(`[generic-subagent-protocol] already patched: ${relPath}`);
    return;
  }
  const next = applyFn(orig);
  if (next === orig || !next.includes(marker)) {
    throw new Error(`[generic-subagent-protocol] anchor not found in ${relPath}; review before upgrading`);
  }
  // Syntax check before writing
  new vm.Script(next, { filename: file });
  fs.writeFileSync(file, next, 'utf8');
  console.log(`[generic-subagent-protocol] patched: ${relPath}`);
}

// 1. BaseAdapter (generic modelMeta + sendSubagentEvent)
patchFile('src/adapters/base.js', 'async sendSubagentEvent(', (s) => {
  s = s.replace(
    `  modelLabel() {\n    const fromWorkspace = String(this.workspaceModel || '').trim();\n    if (fromWorkspace) return fromWorkspace;\n    return configuredModel(this.agentType, this.agentEnv);\n  }`,
    `  modelLabel() {\n    const fromWorkspace = String(this.workspaceModel || '').trim();\n    if (fromWorkspace) return fromWorkspace;\n    return configuredModel(this.agentType, this.agentEnv);\n  }\n\n  modelMeta() {\n    const fromWorkspace = String(this.workspaceModel || '').trim();\n    if (fromWorkspace) return { model: fromWorkspace, model_source: 'workspace' };\n    const model = this.modelLabel();\n    if (!model) return {};\n    return { model, model_source: 'settings' };\n  }`
  );
  s = s.replace(
    `  async sendStatus(channel, content, extraMeta) {\n    if (this._isMuted(channel)) return;\n    try {\n      await this.client.sendMessage(this.workspaceId, channel, this.token, content, {\n        senderType: 'agent',\n        senderName: this.agentName,\n        messageType: 'status',\n        metadata: { agent_mode: this._mode, ...extraMeta },\n        sessionId: this._sessionId,\n      });\n    } catch (e) {\n      if (e instanceof SessionRevokedError) this._onSessionRevoked();\n    }\n  }`,
    `  async sendStatus(channel, content, extraMeta) {\n    if (this._isMuted(channel)) return;\n    try {\n      const baseMeta = typeof this.modelMeta === 'function' ? this.modelMeta() : {};\n      await this.client.sendMessage(this.workspaceId, channel, this.token, content, {\n        senderType: 'agent',\n        senderName: this.agentName,\n        messageType: 'status',\n        metadata: { agent_mode: this._mode, ...baseMeta, ...extraMeta },\n        sessionId: this._sessionId,\n      });\n    } catch (e) {\n      if (e instanceof SessionRevokedError) this._onSessionRevoked();\n    }\n  }\n\n  async sendSubagentEvent(channel, subagent) {\n    if (this._isMuted(channel) || !subagent || !subagent.id) return;\n    const payload = {\n      id: String(subagent.id).slice(0, 80),\n      role: String(subagent.role || subagent.name || 'Subagent').slice(0, 80),\n      provider: subagent.provider ? String(subagent.provider).slice(0, 40) : (this.agentType || 'agent'),\n      status: subagent.status || 'running',\n    };\n    if (subagent.model) payload.model = String(subagent.model).slice(0, 120);\n    if (subagent.reasoning_effort) payload.reasoning_effort = String(subagent.reasoning_effort).slice(0, 32);\n    if (subagent.task) payload.task = String(subagent.task).slice(0, 280);\n    if (subagent.step) payload.step = String(subagent.step).slice(0, 220);\n    if (subagent.summary) payload.summary = String(subagent.summary).slice(0, 600);\n    if (typeof subagent.elapsed_ms === 'number') payload.elapsed_ms = Math.max(0, Math.round(subagent.elapsed_ms));\n    const badge = [payload.model, payload.reasoning_effort].filter(Boolean).join(' · ');\n    const detail = payload.step || payload.summary || payload.task || '';\n    const line = \`Subagent [\${payload.role}\${badge ? \` · \${badge}\` : ''}] (\${payload.status})\${detail ? \`: \${detail}\` : ''}\`;\n    return this.sendStatus(channel, line, { subagent: payload });\n  }`
  );
  s = s.replace(
    `      await this._replyOutbox().enqueue({\n        channel, content,\n        metadata: { status_kind: statusKind, ...((model || this.modelLabel()) ? { model: model || this.modelLabel() } : {}), ...(this._channelTriggerId?.[channel] ? { in_reply_to: this._channelTriggerId[channel] } : {}) },\n      });`,
    `      const baseMeta = typeof this.modelMeta === 'function' ? this.modelMeta() : {};\n      const resolvedModel = model || baseMeta.model || this.modelLabel();\n      await this._replyOutbox().enqueue({\n        channel, content,\n        metadata: {\n          status_kind: statusKind,\n          ...baseMeta,\n          ...(resolvedModel ? { model: resolvedModel } : {}),\n          ...(this._channelTriggerId?.[channel] ? { in_reply_to: this._channelTriggerId[channel] } : {}),\n        },\n      });`
  );
  return s;
});

// 2. Antigravity stream reducer (emit `subagent` actions for invoke_subagent / run_workflow)
patchFile('src/adapters/antigravity-stream.js', 'this._subagents = new Map()', (s) => {
  s = s.replace(
    `    this._toolSteps = new Set(); // step_index values already announced`,
    `    this._toolSteps = new Set(); // step_index values already announced\n    this._subagents = new Map(); // step_index -> subagent descriptor`
  );
  s = s.replace(
    `      } else if (step.step_type === 'tool') {\n        // Announce each tool step once, on first sight — agy repeats the step\n        // across ACTIVE/DONE updates.\n        const key = step.step_index != null ? step.step_index : \`t\${this._toolSteps.size}\`;\n        if (!this._toolSteps.has(key)) {\n          this._toolSteps.add(key);\n          const info = step.tool_info || {};\n          const name = info.name || step.tool_name || 'tool';\n          actions.push({ type: 'tool', name, preview: toolPreview(info.parameters) });\n          // A tool ran: any text before it was narration, not the answer.\n          this._blocks = [];\n        }\n      }`,
    `      } else if (step.step_type === 'tool') {\n        const key = step.step_index != null ? step.step_index : \`t\${this._toolSteps.size}\`;\n        const info = step.tool_info || {};\n        const name = info.name || step.tool_name || 'tool';\n        const params = (info.parameters && typeof info.parameters === 'object') ? info.parameters : {};\n        const isSubagentTool = name === 'invoke_subagent' || name === 'run_workflow';\n        if (isSubagentTool) {\n          let sub = this._subagents.get(key);\n          if (!sub) {\n            const role = name === 'run_workflow'\n              ? (params.Description || 'Workflow').slice(0, 80)\n              : (params.Role || params.TypeName || 'Subagent').slice(0, 80);\n            const task = name === 'run_workflow' ? (params.Description || '') : (params.Prompt || '');\n            sub = { id: \`agy-\${key}\`, role, model: params.Model || 'inherit', task: String(task).replace(/\\s+/g, ' ').slice(0, 240), done: false };\n            this._subagents.set(key, sub);\n            this._toolSteps.add(key);\n            this._blocks = [];\n            actions.push({ type: 'subagent', id: sub.id, role: sub.role, model: sub.model, task: sub.task, status: step.state === 'DONE' ? 'completed' : 'running' });\n            if (step.state === 'DONE') sub.done = true;\n          } else if (step.state === 'DONE' && !sub.done) {\n            sub.done = true;\n            actions.push({ type: 'subagent', id: sub.id, role: sub.role, model: sub.model, task: sub.task, status: step.error ? 'failed' : 'completed' });\n          }\n        } else if (!this._toolSteps.has(key)) {\n          this._toolSteps.add(key);\n          actions.push({ type: 'tool', name, preview: toolPreview(params, name) });\n          this._blocks = [];\n        }\n      }`
  );
  return s;
});

// 3. Antigravity adapter (route `action.type === 'subagent'` to sendSubagentEvent)
patchFile('src/adapters/antigravity.js', "action.type === 'subagent'", (s) => {
  return s.replace(
    `              } else if (action.type === 'tool') {\n                try { await this.sendStatus(msgChannel, \`\${action.name} › \${action.preview}\`); } catch {}\n              }`,
    `              } else if (action.type === 'tool') {\n                try { await this.sendStatus(msgChannel, \`\${action.name} › \${action.preview}\`); } catch {}\n              } else if (action.type === 'subagent') {\n                const tierMap = {\n                  flash_lite: { model: 'gemini-4-hydrogen-low', reasoning_effort: 'low' },\n                  flash: { model: 'gemini-4-hydrogen-medium', reasoning_effort: 'medium' },\n                  pro: { model: 'gemini-4-neon-high', reasoning_effort: 'high' },\n                };\n                const mapped = tierMap[action.model] || null;\n                const resolvedModel = mapped ? mapped.model : (action.model && action.model !== 'inherit' ? action.model : this.modelLabel());\n                const effort = mapped ? mapped.reasoning_effort : (resolvedModel && String(resolvedModel).match(/[-(](low|medium|high|xhigh|max|minimal)\\)?$/i)?.[1]?.toLowerCase());\n                try {\n                  await this.sendSubagentEvent(msgChannel, { id: action.id, role: action.role, provider: 'antigravity', model: resolvedModel, reasoning_effort: effort, status: action.status, task: action.task });\n                } catch {}\n              }`
  );
});

// 4. Codex adapter (map collab_agent_tool_call / subagent items)
patchFile('src/adapters/codex.js', "item.type === 'collab_agent_tool_call'", (s) => {
  return s.replace(
    `        } else if (eventType === 'item.completed') {\n          const item = event.item || {};\n          const kind = String(item.type || 'unknown');\n          itemCounts[kind] = (itemCounts[kind] || 0) + 1;`,
    `        } else if (eventType === 'item.started') {\n          const item = event.item || {};\n          if (item.type === 'collab_agent_tool_call' || item.type === 'subagent') {\n            hasToolUseSinceLastText = true;\n            ranTools = true;\n            try {\n              await this.sendSubagentEvent(msgChannel, { id: item.id || item.call_id || \`codex-\${Date.now()}\`, role: item.agent_type || item.role || item.tool || 'Subagent', provider: 'codex', model: item.model || this.modelLabel(), reasoning_effort: item.reasoning_effort || item.effort || undefined, status: 'running', task: item.prompt || item.message || '' });\n            } catch {}\n          }\n        } else if (eventType === 'item.completed') {\n          const item = event.item || {};\n          const kind = String(item.type || 'unknown');\n          itemCounts[kind] = (itemCounts[kind] || 0) + 1;\n          if (item.type === 'collab_agent_tool_call' || item.type === 'subagent') {\n            hasToolUseSinceLastText = true;\n            ranTools = true;\n            const failed = item.status === 'failed' || item.status === 'error';\n            try {\n              await this.sendSubagentEvent(msgChannel, { id: item.id || item.call_id || \`codex-\${Date.now()}\`, role: item.agent_type || item.role || item.tool || 'Subagent', provider: 'codex', model: item.model || this.modelLabel(), reasoning_effort: item.reasoning_effort || item.effort || undefined, status: failed ? 'failed' : 'completed', task: item.prompt || item.message || '', summary: typeof item.output === 'string' ? item.output.slice(0, 400) : undefined });\n            } catch {}\n          }`
  );
});

// 5. Claude adapter (map Agent / Task tool calls)
patchFile('src/adapters/claude.js', "toolName === 'Agent' || toolName === 'Task'", (s) => {
  return s.replace(
    `            let inputPreview = '';`,
    `            if ((toolName === 'Agent' || toolName === 'Task') && block.input && typeof block.input === 'object') {\n              const inp = block.input;\n              const subId = block.id || \`claude-\${Date.now()}\`;\n              try {\n                await this.sendSubagentEvent(pp.msgChannel, { id: subId, role: inp.description || inp.subagent_type || 'Subagent', provider: 'claude', model: inp.model || this.modelLabel(), status: 'running', task: inp.prompt || inp.description || '' });\n              } catch {}\n              pp.everPostedAnything = true;\n              continue;\n            }\n            let inputPreview = '';`
  );
});
