"""Read only the model and reasoning fields associated with an agent's channel."""
import json, re, socketserver, sqlite3
from pathlib import Path
from contextlib import closing

HOME = Path.home()
ROOT = HOME / '.openagents'
SOCK = ROOT / 'quota/run.sock'
NETWORK = 'b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46'

def lookup(agent, kind, channel, selected):
    if not re.fullmatch(r'[a-zA-Z0-9_-]+',agent) or kind not in ('codex','antigravity'):
        return {}
    sessions = ROOT / 'sessions' / f'{NETWORK}_{agent}_{kind}.json'
    session = json.loads(sessions.read_text()).get(channel) if sessions.is_file() else None
    if kind == 'antigravity':
        active_path = ROOT / 'quota' / 'agy-active.json'
        active = {}
        if active_path.is_file():
            try:
                active = json.loads(active_path.read_text()).get(f'{agent}:{channel}') or {}
            except Exception:
                active = {}
        if not session and not selected and not active.get('model'):
            return {}
        if selected:
            model = selected
            source = 'workspace'
        elif active.get('model'):
            model = active['model']
            source = active.get('model_source') or 'auto'
        else:
            model = json.loads((HOME/'.gemini/antigravity-cli/settings.json').read_text()).get('model','')
            source = 'settings'
        effort = re.search(r'[-(](low|medium|high|xhigh|max|minimal)\)?$',model,re.I)
        result = dict(model=model,model_source=source)
        if effort:
            result.update(reasoning_effort=effort[1].lower(),effort_source=source)
        return result
    if not session:
        return {}
    for root in (ROOT/'agents'/agent/'.codex', HOME/'.codex'):
        for path in sorted(root.glob('state_*.sqlite'),reverse=True):
            with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=.04)) as db:
                row = db.execute('SELECT model,reasoning_effort FROM threads WHERE id=?',(session,)).fetchone()
            if row and row[0]:
                model, effort = row
                result = dict(model=model,model_source='thread')
                result['reasoning_effort'] = 'default'
                if effort:
                    result.update(reasoning_effort=effort)
                else:
                    cache = root/'models_cache.json'
                    if cache.exists():
                        models = json.loads(cache.read_text())['models']
                        default = next((m.get('default_reasoning_level') for m in models if m['slug']==model),None)
                        if default:
                            result.update(reasoning_effort=default,effort_source='default')
                return result
    return {}

class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(.5)
        try:
            data = lookup(*json.loads(self.rfile.readline(2048)))
        except Exception:
            data = {}
        self.wfile.write(json.dumps(data).encode())

if __name__ == '__main__':
    if SOCK.is_socket():
        SOCK.unlink()
    with socketserver.UnixStreamServer(str(SOCK),Handler) as service:
        service.serve_forever()
