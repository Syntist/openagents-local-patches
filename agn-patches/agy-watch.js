const fs = require('fs'), path = require('path');
const root = process.env.OPENAGENTS_LAUNCHER_DIR || path.join(require('os').homedir(),'.openagents/nodejs/node_modules/@openagents-org/agent-launcher');
const file = path.join(root,'src/adapters/antigravity.js');
let s = fs.readFileSync(file,'utf8');
if (!s.includes("require('../agy-watch')")) {
  function edit(a,b) {
    if (s.split(a).length !== 2) throw Error('Review adapter before patching: '+a);
    s = s.replace(a,()=>b);
  }
  const start = s.indexOf('          let consecutiveTimeouts = 0;');
  const end = s.indexOf('          startTimeoutMonitor();',start);
  if(start<0 || end<start || end-start>2000) throw Error('Unexpected timeout monitor');
  edit(s.slice(start,end+'          startTimeoutMonitor();'.length),`          const watchdog = require('../agy-watch').monitor(proc,
            text => this.sendStatus(msgChannel, text).catch(() => {}),
            () => {
              this._log(watchdog.error);
              this._stopProcess(proc).catch(err => this._log(String(err)));
            });
          const resetTimeout = watchdog.reset;
          const timeoutTimer = setInterval(watchdog.tick, 15000);
          let stderrTail = '';
          proc.stderr?.on('data', chunk => {
            stderrTail = (stderrTail + chunk.toString()).slice(-512);
            watchdog.stderr(stderrTail);
            if (stderrTail.includes('background task')) stderrTail = '';
          });`);
  edit('if (response && !failed) {',`if (watchdog.error) {
              try { await this.sendError(msgChannel, watchdog.error); } catch {}
              resolve(false);
            } else if (response && !failed) {`);
  new Function(s);
}
fs.copyFileSync(path.join(__dirname,'agy-watch-module.js'),path.join(root,'src/agy-watch.js'));
fs.writeFileSync(file,s);
require(file);
