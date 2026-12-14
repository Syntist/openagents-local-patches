#!/usr/bin/env bash
set -euo pipefail

export PATH="/home/syntist/.local/bin:/home/syntist/.openagents/nodejs/bin:/home/syntist/.openagents/nodejs/node_modules/.bin:$PATH"
REPO_DIR="/home/syntist/openagents"
DEPLOY_DIR="$REPO_DIR/deploy"

echo "[1/5] Pulling latest OpenAgents (preserving local patches)..."
git -C "$REPO_DIR" pull --rebase --autostash

echo "[2/5] Rebuilding and force-recreating Podman containers..."
cd "$DEPLOY_DIR"
podman-compose up -d --build --force-recreate

echo "[3/5] Running database migrations & restarting host bridges..."
podman exec deploy_backend_1 alembic upgrade head
podman restart deploy_backend_1
systemctl --user restart openagents-quota.service openagents-run-info.service || true

echo "[4/5] Updating agn CLI & re-applying all agent-launcher patches..."
if [[ -x /home/syntist/.local/bin/agn ]]; then
  /home/syntist/.local/bin/agn update || true
fi

echo "[5/5] Verifying health..."
curl -sf http://10.0.0.17:8000/health && echo ""
curl -sf -o /dev/null -w "frontend: HTTP %{http_code}\n" http://10.0.0.17:3000/a6c66d9d
