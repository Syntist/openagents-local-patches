# Local OpenAgents Host Access (No MCP Needed)

When running inside the self-hosted OpenAgents workspace (`a6c66d9d` / `b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46`):

- **Attached images & workspace files:** Do not look for `workspace_read_file` MCP tools. Uploaded files live directly on local disk under `/home/syntist/Documents/<workspace_id>/<file_id>/` — locate the file there and open it directly with `read_file`.
- **Workspace REST API (routines, todos, history, knowledge):** Use `curl` against `http://10.0.0.17:8000` with header `X-Workspace-Token: <token from ~/.openagents/daemon.yaml for slug a6c66d9d>` whenever you need to list/update routines, todos, or channel history.
- **OpenAgents Shared Browser (visible live in the workspace Browser panel):** When asked to browse or inspect a public `http(s)` website, use the shared browser API at `http://10.0.0.17:8000/v1/browser/tabs` (header `X-Workspace-Token`):
  - Open tab: `POST /v1/browser/tabs` with JSON `{"network":"b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46","url":"https://...","source":"openagents:<your_agent_name>","channel":"<current_channel>"}` (returns `data.id`).
  - Actions: `POST /v1/browser/tabs/<id>/navigate`, `/click`, `/type`, `/press_key`, `/evaluate`; read page with `GET /v1/browser/tabs/<id>/snapshot?network=b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46` or save PNG with `GET /v1/browser/tabs/<id>/screenshot?network=b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46` (then inspect with `read_file`).
  - Close tab when done (unless the user wants to keep viewing it): `DELETE /v1/browser/tabs/<id>?network=b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46`.
  - Note: OpenAgents' shared browser only allows public `http(s)` URLs (not `localhost`/LAN IPs).
- **Orchestrator role:** If your agent name is `orchestrator`, always read and follow `/home/syntist/.openagents/agents/orchestrator/AGENTS.md` even when working inside a thread's custom Project folder.
- **Generic Ephemeral Subagents (`oa-subagent`):** Any agent can spawn ephemeral subagents on any installed CLI provider (`agy`, `codex`, `gemini`, `claude`, `opencode`) with any model and reasoning level — without registering permanent workspace agents — using `/home/syntist/.local/bin/oa-subagent run --provider <p> --model <m> --reasoning <level> --role "<Role>" --cwd "<dir>" --channel "<current_channel>" --parent "<your_agent_name>" --prompt "..."` (list models with `/home/syntist/.local/bin/oa-subagent models`). Live Subagent Cards automatically appear in the thread UI.
