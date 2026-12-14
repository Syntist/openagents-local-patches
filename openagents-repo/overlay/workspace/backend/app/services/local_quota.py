"""Optional self-hosted limits for the signed-in owner of a local CLI."""
import json
import os
import socket


_PROVIDER_BY_TYPE = {
    "codex": "codex",
    "antigravity": "manager",
}


def read_limits(workspace_id, viewer, member):
    owner = os.getenv("LOCAL_QUOTA_OWNER")
    provider = _PROVIDER_BY_TYPE.get((member.agent_type or "").strip().lower())
    if (not owner or viewer.machine or viewer.email != owner or member.owner_email != owner
            or str(workspace_id) != os.getenv("LOCAL_QUOTA_WORKSPACE")
            or not provider):
        return None
    return _snapshot(provider)


def _snapshot(agent, timeout=10):
    try:
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(timeout)
            client.connect("/run/local-quota/usage.sock")
            client.sendall((agent + "\n").encode())
            with client.makefile("rb") as stream:
                return json.loads(stream.read(32768))
    except (OSError, ValueError):
        return None


def _empty(snapshot, labels, now):
    if not isinstance(snapshot, dict) or not isinstance(snapshot.get("windows"), list):
        return False
    for row in snapshot["windows"]:
        if not isinstance(row, dict) or row.get("label") not in labels:
            continue
        reset = row.get("reset")
        if row.get("left") == 0 and (reset is None or
                                     isinstance(reset, (int, float)) and reset > now):
            return True
    return False


def routing_limits(workspace_id, agents):
    """Read shared pools once per decision. Unknown limits leave agents eligible."""
    import time
    owner = os.getenv("LOCAL_QUOTA_OWNER")
    if not owner or str(workspace_id) != os.getenv("LOCAL_QUOTA_WORKSPACE"):
        return set(), False
    local = {n: (kind, model) for n, (kind, model, email) in agents.items()
             if email == owner}
    codex = _snapshot("codex", 3)
    agy = (_snapshot("manager", 3) if any(k == "antigravity" for k, _ in local.values())
           else None)
    now = time.time() * 1000
    classifier_empty = _empty(codex, ("Session · 5 hours", "Weekly"), now)

    def exhausted(group):
        return _empty(agy, (group + " · 5 hours", group + " · Weekly"), now)

    gemini = exhausted("Gemini Models")
    third = exhausted("Claude and GPT models")
    blocked = set()
    for name, (kind, model) in local.items():
        if kind == "codex" and classifier_empty:
            blocked.add(name)
        elif kind == "antigravity":
            key = (model or "").strip().lower()
            if ((gemini and third) or (gemini and key.startswith("gemini"))
                    or (third and key.startswith(("claude", "gpt")))):
                blocked.add(name)
    return blocked, classifier_empty
