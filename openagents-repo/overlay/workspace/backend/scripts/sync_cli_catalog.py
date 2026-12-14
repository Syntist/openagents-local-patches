"""Refresh local fallback models before building the self-hosted backend."""
import json
from pathlib import Path
import subprocess

def collect():
    result = {}
    for kind, agent in [('codex', 'codex'), ('antigravity', 'manager')]:
        data = json.loads(subprocess.check_output(['agn','models',agent,'--json'], timeout=45))
        if data.get('type') != kind or not data.get('ok') or not data.get('models'):
            raise ValueError(f'No usable models for {agent}')
        result[kind] = [dict(id=m['id'], label=m['label'], category='chat') for m in data['models']]
    return result

if __name__ == '__main__':
    path = Path(__file__).resolve().parents[1] / 'registry/local/cli.json'
    path.parent.mkdir(exist_ok=True)
    models = collect()
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(models, indent=2) + '\n')
    temp.replace(path)
    print({k:len(v) for k,v in models.items()})
