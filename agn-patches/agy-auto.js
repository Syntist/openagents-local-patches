const fs = require('fs'), path = require('path');
const root = process.env.OPENAGENTS_LAUNCHER_DIR || path.join(require('os').homedir(),'.openagents/nodejs/node_modules/@openagents-org/agent-launcher');
const file = path.join(root,'src/adapters/antigravity.js');
let s = fs.readFileSync(file,'utf8');
const hook = "require('../agy-auto').install(AntigravityAdapter);";
const selection = "require('../agy-auto').current() || resolveAntigravityModel(this.workspaceModel, env)";
if (!s.includes(hook)) {
  s = s.replace('const model = resolveAntigravityModel(this.workspaceModel, env);','const model = '+selection+';')
    .replace('module.exports = AntigravityAdapter;',hook+'\nmodule.exports = AntigravityAdapter;');
}
if (!s.includes(hook) || !s.includes(selection) || !s.includes('_handleMessage(msg)')) throw Error('Unexpected Antigravity adapter. Review before upgrading.');
fs.copyFileSync(path.join(__dirname,'agy-auto-module.js'),path.join(root,'src/agy-auto.js'));
if(s !== fs.readFileSync(file,'utf8')) fs.writeFileSync(file,s);
require(file);
