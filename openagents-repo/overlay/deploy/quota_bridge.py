"""Local, read-only CLI quota bridge. No credentials or account identifiers leave the host."""
import json
import os
import socketserver
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

HOME = Path.home()
SOCKET = HOME / '.openagents/quota/usage.sock'
TOOLS = HOME / '.local/share/mise/installs'

def codex():
    p = subprocess.Popen([TOOLS/'codex/latest/bin/codex', 'app-server'],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        def call(i, method, params):
            print(json.dumps(dict(id=i, method=method, params=params)), file=p.stdin, flush=True)
            for line in p.stdout:
                msg = json.loads(line)
                if msg.get('id') == i:
                    return msg['result']
            raise RuntimeError('No response')
        call(0, 'initialize', {'clientInfo': {'name':'workspace_limits','version':'1'}})
        data = call(1, 'account/rateLimits/read', {})
        pools = data.get('rateLimitsByLimitId') or {'codex':data['rateLimits']}
        for key, pool in pools.items():
            for field in ('primary','secondary'):
                w = pool.get(field)
                if not w:
                    continue
                minutes = w.get('windowDurationMins')
                label = {300:'Session · 5 hours',10080:'Weekly'}.get(minutes, f'{minutes} min' if minutes else field.title())
                if key != 'codex':
                    label = key + ' · ' + label
                yield dict(label=label, left=100-w['usedPercent'], reset=w['resetsAt']*1000 if w.get('resetsAt') else None)
    finally:
        p.terminate()
        try:
            p.wait(timeout=1)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()

def agy():
    raw = subprocess.check_output([TOOLS/'antigravity-cli/latest/agy','usage','--json'])
    for group in json.loads(raw)['command']['data']['groups']:
        for bucket in group['buckets']:
            period = {'weekly':'Weekly','5h':'5 hours'}.get(bucket['window'],bucket['window'])
            reset = bucket.get('reset_time')
            yield dict(label=group['name']+' · '+period, left=round(100*bucket['remaining_fraction']),
                       reset=int(datetime.fromisoformat(reset.replace('Z','+00:00')).timestamp()*1000) if reset else None)

def collect(agent):
    rows = list(codex() if agent == 'codex' else agy())
    if not rows or not all(0 <= r['left'] <= 100 for r in rows):
        raise ValueError('Invalid quota')
    return dict(provider='Codex' if agent=='codex' else 'Antigravity', checked=int(time.time()*1000), windows=rows)

class Handler(socketserver.StreamRequestHandler):
    cache = {}
    def handle(self):
        self.connection.settimeout(2)
        agent = self.rfile.readline(32).strip().decode()
        if agent not in ('codex','manager'):
            return
        now = time.time()*1000
        data = self.cache.get(agent)
        if not data or now-data['checked'] > 30000 or any(data['checked'] < (r['reset'] or 0) <= now for r in data['windows']):
            with subprocess.Popen([sys.executable,__file__,agent],stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL,start_new_session=True) as proc:
                try:
                    data = json.loads(proc.communicate(timeout=8)[0])
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid,9)
                    return
                except ValueError:
                    return
            self.cache[agent] = data
        self.wfile.write(json.dumps(data).encode())

if __name__ == '__main__':
    if len(sys.argv)>1:
        print(json.dumps(collect(sys.argv[1])))
    else:
        if SOCKET.is_socket():
            SOCKET.unlink()
        with socketserver.UnixStreamServer(str(SOCKET), Handler) as server:
            server.serve_forever()
