# OpenAgents Local Patches & Orchestration Suite

Reproducible collection of all local patches, host CLI helpers, systemd user services, and agent playbooks for a self-hosted OpenAgents workspace running **Codex** + **Antigravity (`agy`)**.

## Features Included

1. **Generic Subagent Protocol & Live Subagent Cards UI**
   - `BaseAdapter.sendSubagentEvent()` (`metadata.subagent`) + thin native mappers for **Antigravity**, **Codex**, and **Claude Code** (`agn-patches/generic-subagent-protocol.js`).
   - Live expandable **Subagent Cards** (`subagent-cards.tsx` + `intermediate-steps.tsx`) showing each subagent's role, provider, model + reasoning effort badge, status, duration, task, steps, and result — plus an active-subagent summary in the parent's `Working` bubble.
2. **Cross-Provider Ephemeral Subagent Runner (`bin/oa-subagent`)**
   - Allows **any** orchestrator agent (`antigravity`, `codex`, etc.) to spawn ephemeral subagents on **any** installed CLI (`agy`, `codex`, `gemini`, `claude`, `opencode`) with **any model and reasoning level** without registering permanent workspace agents.
   - `oa-subagent models` lists all available models and reasoning levels across providers.
3. **Accurate Live Model & Reasoning Badges**
   - `BaseAdapter.modelMeta()`, `agy-auto.js` (quota-aware Antigravity auto-selection + `agy-active.json`), and `deploy/run_info.py` (`openagents-run-info.service`) ensure running and completed messages display the real active model and reasoning effort instead of stale `(configured)` defaults.
4. **Live Subscription Quota Tracking & Quota-Aware Orchestration**
   - `deploy/quota_bridge.py` (`openagents-quota.service`) + `bin/oa-quota` + frontend `agent-usage-card.tsx` for real-time 5-hour & weekly remaining percentages across Codex and Antigravity (Gemini + Claude/GPT).
   - Strict delegate-only `orchestrator` playbook (`playbooks/orchestrator-AGENTS.md`) balancing load across `codex` and `agy` subscriptions.
5. **Per-Thread Project Folder (`workingDir`), Antigravity Model Catalog & Local Password Auth**
   - `agn-patches/thread-cwd.js`, `agn-patches/antigravity-models.js`, `agn-patches/codex-show-hidden-models.js`, `local_auth.py`, `sync_cli_catalog.py`.
6. **Update-Safe Automation & Activity-Aware Watchdog**
   - `agn-patches/agy-watch.js` (`agy-watch-module.js`) prevents Antigravity 5-minute idle timeouts while `oa-subagent` workers or native background shell/build tasks are running, surfaces real timeout errors, and sends live status updates.
   - `bin/agn` wrapper automatically re-applies all 6 `agent-launcher` patches after every `agn update`.
   - `agn-patches/daily-update.sh` & `deploy/update.sh` use `git pull --rebase --autostash` and `podman-compose up -d --build --force-recreate` so local patches survive updates.
7. **LAN HTTP Non-Secure Context Polyfills (`workspace/frontend/app/layout.tsx`)**
   - Polyfills `crypto.randomUUID()` (via `crypto.getRandomValues`) and `navigator.clipboard.writeText()` (via `execCommand('copy')`) so Shared Browser takeover and Copy buttons work cleanly over plain HTTP LAN URLs (e.g. `http://10.0.0.17:3000`).

## Repository Layout

- `openagents-repo/BASE_COMMIT.txt` — upstream OpenAgents commit this patch set was generated against.
- `openagents-repo/openagents-custom.patch` — unified `git diff` of all tracked edits in `openagents`.
- `openagents-repo/overlay/` — new untracked backend, frontend, and deploy files (excludes `.env` / secrets).
- `agn-patches/` — idempotent Node patch scripts for `@openagents-org/agent-launcher` + `daily-update.sh`.
- `bin/` — `~/.local/bin/` helpers (`agn` wrapper, `oa-subagent`, `oa-quota`).
- `systemd/` — user systemd units (`openagents-quota`, `openagents-run-info`, `openagents-daily-update`).
- `playbooks/` — `AGENTS.md` / `GEMINI.md` playbooks for `orchestrator`, `manager`, global Antigravity, and global Codex.

## Quick Reinstall / Reproduction

```bash
# 1. Clone OpenAgents (if not already at ~/openagents)
git clone https://github.com/openagents-org/openagents.git ~/openagents

# 2. Run the installer from this repo
./install.sh
```

> **Note:** Secrets are intentionally excluded. Provide your own `~/openagents/deploy/.env` and `~/.openagents/daemon.yaml` workspace tokens on a fresh host.
