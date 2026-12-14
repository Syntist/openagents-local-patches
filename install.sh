#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPENAGENTS_DIR="${OPENAGENTS_DIR:-$HOME/openagents}"
NODE_BIN="${NODE_BIN:-$HOME/.openagents/nodejs/bin/node}"

echo "[1/6] Applying OpenAgents repo overlay & patch to $OPENAGENTS_DIR..."
if [[ ! -d "$OPENAGENTS_DIR/.git" ]]; then
  echo "Error: OpenAgents git repo not found at $OPENAGENTS_DIR (set OPENAGENTS_DIR=...)" >&2
  exit 1
fi
cp -r "$SCRIPT_DIR/openagents-repo/overlay/." "$OPENAGENTS_DIR/"
if git -C "$OPENAGENTS_DIR" apply --check "$SCRIPT_DIR/openagents-repo/openagents-custom.patch" 2>/dev/null; then
  git -C "$OPENAGENTS_DIR" apply "$SCRIPT_DIR/openagents-repo/openagents-custom.patch"
  echo "  Applied openagents-custom.patch cleanly."
else
  echo "  Note: openagents-custom.patch already applied or needs manual merge — skipping git apply."
fi

echo "[2/6] Installing agn patch scripts to ~/.openagents/patches/..."
mkdir -p "$HOME/.openagents/patches"
cp "$SCRIPT_DIR/agn-patches/"* "$HOME/.openagents/patches/"
chmod +x "$HOME/.openagents/patches/daily-update.sh"

echo "[3/6] Installing host CLI helpers to ~/.local/bin/..."
mkdir -p "$HOME/.local/bin"
cp "$SCRIPT_DIR/bin/agn" "$SCRIPT_DIR/bin/oa-quota" "$SCRIPT_DIR/bin/oa-subagent" "$HOME/.local/bin/"
chmod +x "$HOME/.local/bin/agn" "$HOME/.local/bin/oa-quota" "$HOME/.local/bin/oa-subagent"

echo "[4/6] Installing user systemd units..."
mkdir -p "$HOME/.config/systemd/user"
cp "$SCRIPT_DIR/systemd/"* "$HOME/.config/systemd/user/"
systemctl --user daemon-reload || true
systemctl --user enable --now openagents-quota.service openagents-run-info.service || true

echo "[5/6] Installing agent playbooks..."
mkdir -p "$HOME/.openagents/agents/orchestrator" "$HOME/.openagents/agents/manager" "$HOME/.gemini" "$HOME/.codex"
cp "$SCRIPT_DIR/playbooks/orchestrator-AGENTS.md" "$HOME/.openagents/agents/orchestrator/AGENTS.md"
cp "$SCRIPT_DIR/playbooks/manager-AGENTS.md" "$HOME/.openagents/agents/manager/AGENTS.md"
cp "$SCRIPT_DIR/playbooks/gemini-GEMINI.md" "$HOME/.gemini/GEMINI.md"
cp "$SCRIPT_DIR/playbooks/codex-AGENTS.md" "$HOME/.codex/AGENTS.md"

echo "[6/6] Applying agent-launcher patches..."
if [[ -x "$NODE_BIN" ]]; then
  "$NODE_BIN" "$HOME/.openagents/patches/antigravity-models.js"
  "$NODE_BIN" "$HOME/.openagents/patches/codex-show-hidden-models.js"
  "$NODE_BIN" "$HOME/.openagents/patches/agy-auto.js"
  "$NODE_BIN" "$HOME/.openagents/patches/thread-cwd.js"
  "$NODE_BIN" "$HOME/.openagents/patches/generic-subagent-protocol.js"
  "$NODE_BIN" "$HOME/.openagents/patches/agy-watch.js"
else
  echo "  Warning: $NODE_BIN not found; install agn first then re-run patch scripts."
fi

echo ""
echo "Done! Next steps:"
echo "  1. Ensure $OPENAGENTS_DIR/deploy/.env is configured."
echo "  2. Rebuild stack: cd $OPENAGENTS_DIR/deploy && podman-compose up -d --build --force-recreate"
echo "  3. Restart agn daemon: agn down && agn up"
