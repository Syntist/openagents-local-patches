"""Snapshot display metadata at message ingestion, without blocking on CLI calls."""
import json
import os
import socket

def annotate(db, workspace, source, target, metadata):
    if (str(workspace.id) != os.getenv('LOCAL_QUOTA_WORKSPACE') or
            not source.startswith('openagents:') or not target.startswith('channel/')):
        return
    from app.models import WorkspaceMember
    name = source.split(':', 1)[1]
    member = db.get(WorkspaceMember, (str(workspace.id), name))
    if not member or member.owner_email != os.getenv('LOCAL_QUOTA_OWNER'):
        return
    info = {}
    if member.agent_type in ('codex', 'antigravity'):
        request = [name, member.agent_type, target.split('/', 1)[1], metadata.get('model') or member.model]
        try:
            with socket.socket(socket.AF_UNIX) as client:
                client.settimeout(.15)
                client.connect('/run/local-quota/run.sock')
                client.sendall((json.dumps(request)+'\n').encode())
                with client.makefile('rb') as stream:
                    info = json.loads(stream.read(2048))
        except (OSError, ValueError):
            pass
    if metadata.get('model') and metadata['model'] != info.get('model'):
        return
    if not info and member.model:
        info = dict(model=member.model, model_source='settings')
    for key, value in info.items():
        if isinstance(value, str) and 0 < len(value) <= 160:
            metadata.setdefault(key, value)
