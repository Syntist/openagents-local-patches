# OpenAgents Workspace Shared Browser & Local Host Access

When running inside the self-hosted OpenAgents workspace (`a6c66d9d` / `b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46`):

- **OpenAgents Shared Browser (visible live in the workspace Browser panel):** Whenever asked to browse, open, or inspect a public `http(s)` website, use the OpenAgents Shared Browser API at `http://10.0.0.17:8000/v1/browser/tabs` (header `X-Workspace-Token: <token from ~/.openagents/daemon.yaml for slug a6c66d9d>`) instead of headless curl/local scripts so the user can watch live in the Browser panel:
  - Open tab: `POST /v1/browser/tabs` with JSON `{"network":"b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46","url":"https://...","source":"openagents:codex","channel":"<current_channel>"}` (returns `data.id`).
  - Actions: `POST /v1/browser/tabs/<id>/navigate`, `/click`, `/type`, `/press_key`, `/evaluate`; read page with `GET /v1/browser/tabs/<id>/snapshot?network=b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46` or save PNG with `GET /v1/browser/tabs/<id>/screenshot?network=b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46`.
  - Close tab when done (unless the user wants to keep viewing it): `DELETE /v1/browser/tabs/<id>?network=b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46`.
  - Note: OpenAgents' shared browser only allows public `http(s)` URLs (not `localhost`/LAN IPs).
- **Attached workspace files:** Uploaded files also live locally under `/home/syntist/Documents/<workspace_id>/<file_id>/`.
- **Generic Ephemeral Subagents (`oa-subagent`):** Any agent (including Codex acting as an orchestrator) can spawn ephemeral subagents on any installed CLI provider (`agy`, `codex`, `gemini`, `claude`, `opencode`) with any model and reasoning level — without registering permanent workspace agents — using `/home/syntist/.local/bin/oa-subagent run --provider <p> --model <m> --reasoning <level> --role "<Role>" --cwd "<dir>" --channel "<current_channel>" --parent "<your_agent_name>" --prompt "..."` (list models with `/home/syntist/.local/bin/oa-subagent models`). Live Subagent Cards automatically appear in the thread UI.
