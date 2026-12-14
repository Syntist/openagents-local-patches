#!/usr/bin/env bash
# Daily auto-update: mise tools, OpenAgents server/UI (podman), host bridges, then agn (re-applies all patches & restarts daemon last).
set -euo pipefail
export PATH="/home/syntist/.local/bin:/home/syntist/.openagents/nodejs/bin:/home/syntist/.openagents/nodejs/node_modules/.bin:$PATH"
exec 9>/tmp/daily-update.lock; flock -n 9 || exit 0
echo "=== $(date -Is) ==="

mise upgrade codex antigravity-cli && mise prune -y codex antigravity-cli

# Preserve all local OpenAgents repo patches (Subagent Cards, quota, run_info, local auth, thread cwd)
cd /home/syntist/openagents && git pull --rebase --autostash

# Rebuild and force-recreate containers so new frontend/backend images always take effect
cd /home/syntist/openagents/deploy \
  && podman-compose up -d --build --force-recreate \
  && podman exec deploy_backend_1 alembic upgrade head \
  && podman restart deploy_backend_1

systemctl --user restart openagents-quota.service openagents-run-info.service router-shim.service || true

sleep 10
curl -sf http://10.0.0.17:8000/health && echo " backend healthy"
curl -sf -o /dev/null -w "frontend: HTTP %{http_code}\n" http://10.0.0.17:3000/a6c66d9d

# Uses /home/syntist/.local/bin/agn wrapper, which re-applies all agent-launcher patches and restarts daemon
/home/syntist/.local/bin/agn update

echo "=== done $(date -Is) ==="
