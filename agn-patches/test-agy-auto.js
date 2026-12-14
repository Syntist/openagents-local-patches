const assert = require('node:assert/strict');
const src = (process.env.OPENAGENTS_LAUNCHER_DIR || require('os').homedir()+'/.openagents/nodejs/node_modules/@openagents-org/agent-launcher')+'/src/';
const {choose,select}=require(src+'agy-auto');
const Adapter=require(src+'adapters/antigravity');
const groups=(g,c)=>['Gemini Models','Claude and GPT models'].map((name,i)=>({name,buckets:[{remaining_fraction:1},{remaining_fraction:i?c:g}]}));
const ids=['gemini-4-neon-medium','claude-sonnet-5-5-medium'];
assert.equal(choose(groups(1,1),ids),ids[0]);
assert.equal(choose(groups(0,1),ids),ids[1]);
assert.throws(()=>choose(groups(0,0),ids));
const a=Object.create(Adapter.prototype);
Object.assign(a,{agentEnv:{...process.env,AGY_MODEL:ids[1]},_findAgyBinary:()=> 'agy',_ensureAgyAuth:()=>{},pinnedPromptOpts:()=>({}),_channelConversations:{abc:'old'},agentName:'manager',workspaceId:'b69ab1c6-2c30-44e1-a8f4-88fccaa0eb46',_titledSessions:new Set(['abc']),_log:()=>{},sendError:(_,e)=>{throw Error(e)},_stoppedBeforeStart:()=>true,_isMuted:()=>false,client:{sendMessage:async(...args)=>{a.meta=args[4].metadata}}});
const build=a._buildAgyCmd;
a._buildAgyCmd=function(...args){const result=build.apply(this,args);a.command=result.cmd;return result};
(async()=>{
 for(const model of [null,ids[1]]) {
   a.workspaceModel=model;
   await a._handleMessage({content:'dry run',sessionId:'abc'});
   const index=a.command.indexOf('--model');assert(index>0);
   assert.equal(a.meta.model,a.command[index+1]);
   if(model) assert.equal(a.meta.model,model); else assert.equal(a.meta.model_source,"auto");
   console.log(a.meta);
 }
})().catch(e=>{console.error(e);process.exitCode=1});
