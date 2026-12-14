'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');

const cwdStore = new AsyncLocalStorage();

function expandPath(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/')) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed;
}

function isDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function stateFileFor(agentName) {
  if (!agentName) return null;
  return path.join(os.homedir(), '.openagents', 'sessions', `${agentName}-thread-cwd.json`);
}

function loadState(file) {
  if (!file) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveState(file, state) {
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state, null, 2));
  } catch {}
}

async function fetchChannelWorkingDir(client, workspaceId, channel, token) {
  if (!client || !workspaceId || !channel) return '';
  // WorkspaceClient.getSession() strips unknown fields (including workingDir),
  // so read the raw channel response directly when _get/_wsHeaders exist.
  if (typeof client._get === 'function' && typeof client._wsHeaders === 'function') {
    const data = await client._get(
      `/v1/workspaces/${workspaceId}/channels/${channel}`,
      client._wsHeaders(token)
    );
    const result = (data && data.data) || data || {};
    return expandPath(result.workingDir || result.working_dir || '');
  }
  if (typeof client.getSession === 'function') {
    const info = await client.getSession(workspaceId, channel, token);
    return expandPath((info && (info.workingDir || info.working_dir)) || '');
  }
  return '';
}

function install(Adapter) {
  const proto = Adapter.prototype;
  if (proto.__threadCwdInstalled) return;
  proto.__threadCwdInstalled = true;

  Object.defineProperty(proto, 'workingDir', {
    configurable: true,
    enumerable: true,
    get() {
      const scoped = cwdStore.getStore();
      return scoped !== undefined ? scoped : this._baseWorkingDir;
    },
    set(value) {
      this._baseWorkingDir = value;
    },
  });

  const originalHandle = proto._handleMessage;
  proto._handleMessage = async function (msg) {
    const channel = (msg && msg.sessionId) || this.channelName;
    let threadDir = '';

    try {
      threadDir = await fetchChannelWorkingDir(this.client, this.workspaceId, channel, this.token);
    } catch {
      // Fall back to agent default workingDir if channel lookup fails transiently.
    }

    if (threadDir && !isDir(threadDir)) {
      if (typeof this.sendError === 'function') {
        await this.sendError(
          channel,
          `Thread project folder does not exist on host: ${threadDir}. Create it or update the thread's Project folder setting.`
        );
      }
      return;
    }

    const effectiveDir = threadDir || this._baseWorkingDir || '';
    const stateFile = stateFileFor(this.agentName);
    if (!this._channelWorkingDirs) {
      this._channelWorkingDirs = loadState(stateFile);
    }
    const prevDir = this._channelWorkingDirs[channel];
    const hasExistingSession = Boolean(
      (this._channelConversations && this._channelConversations[channel]) ||
      (this._channelThreads && this._channelThreads[channel])
    );
    const shouldReset =
      (prevDir !== undefined && prevDir !== effectiveDir) ||
      (prevDir === undefined && Boolean(threadDir) && hasExistingSession);

    if (shouldReset) {
      if (this._channelConversations && this._channelConversations[channel]) {
        delete this._channelConversations[channel];
      }
      if (this._channelThreads && this._channelThreads[channel]) {
        delete this._channelThreads[channel];
      }
      if (typeof this._saveSessions === 'function') {
        try { this._saveSessions(); } catch {}
      }
      if (typeof this._log === 'function') {
        this._log(`Thread ${channel} project folder changed (${prevDir || 'default'} -> ${effectiveDir || 'default'}); reset CLI session`);
      }
    }

    if (prevDir !== effectiveDir) {
      this._channelWorkingDirs[channel] = effectiveDir;
      saveState(stateFile, this._channelWorkingDirs);
    }

    if (threadDir && typeof this._log === 'function') {
      this._log(`Thread ${channel} using project folder: ${threadDir}`);
    }

    return cwdStore.run(threadDir || undefined, () => originalHandle.call(this, msg));
  };
}

module.exports = { install, expandPath, fetchChannelWorkingDir, current: () => cwdStore.getStore() };
