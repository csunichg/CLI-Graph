// Actual four-vendor packaged installation. Public fixtures only.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn,execFileSync} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
const root=path.resolve('.'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'graph-minimax-session-')),dir=path.join(temp,'core'),home=path.join(temp,'home');
fs.cpSync(path.join(root,'dist/core-linux-x64-session-preview'),dir,{recursive:true});fs.mkdirSync(home);
for(const [src,dst] of [['codex','.codex'],['dsh','.dsh'],['kimi','.kimi-code'],['minimax/home/.minimax','.minimax'],['minimax/home/.minimax-work','.minimax-work']])fs.cpSync(path.join(root,'upstream/agent-speed/spec/fixtures',src),path.join(home,dst),{recursive:true});
assert.ok(!fs.existsSync(path.join(dir,'build/kimi-code-linux-session-adapter'))&&!fs.existsSync(path.join(dir,'build/dsh-linux-session-adapter'))&&!fs.existsSync(path.join(dir,'build/minimax-code-linux-session-adapter')));
const env={PATH:process.env.PATH,HOME:home,KIMI_CODE_HOME:path.join(home,'.kimi-code'),CODEX_HOME:path.join(home,'.codex'),DSH_HOME:path.join(home,'.dsh'),LANG:'C',TZ:'UTC'};
const run=(...args)=>JSON.parse(execFileSync(process.execPath,['scripts/dlc.mjs',...args],{cwd:dir,env,encoding:'utf8'}));
let server,url;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function start(args){server=spawn(process.execPath,['graph/core-server.mjs','--duration','25',...args],{cwd:dir,env,stdio:['ignore','pipe','pipe']});url=await new Promise((res,rej)=>{let s='',err='';server.stderr.on('data',b=>err+=b);server.stdout.on('data',b=>{s+=b;const m=s.match(/GRAPH_READY (http[^\n]+)/);if(m)res(new URL(m[1]));});server.once('error',rej);server.once('exit',x=>rej(Error('server exit '+x+':'+err)));});}
async function until(predicate){for(let i=0;i<50;i++){const r=await fetch(url.origin+'/api/graph',{headers:{'X-Graph-Token':url.hash.slice(1)}});assert.equal(r.status,200);const s=await r.json();if(predicate(s))return s;await sleep(200);}throw Error('SESSION_CORE_SNAPSHOT_TIMEOUT');}
async function stop(){if(server&&server.exitCode===null){const done=once(server,'close');server.kill('SIGINT');await done;}server=null;}
const processArgs=['--dlc','dsh','--dlc','kimi-code','--dlc','minimax-code','--sessions'],allArgs=[...processArgs,'--session-dlc','dsh','--session-dlc','kimi-code','--session-dlc','minimax-code'];
try{
 for(const id of ['dsh','kimi-code','minimax-code']){assert.equal(run('install',id,path.join(root,'dist/dlc',id+'-0.1.0.dlc.json')).status,'installed_disabled');assert.equal(run('install-session',id,path.join(root,'dist',id+'-linux-x64-session-preview')).status,'installed_disabled');}
 assert.deepEqual(run('list-sessions').map(x=>[x.id,x.state]),[['dsh','installed_disabled'],['kimi-code','installed_disabled'],['minimax-code','installed_disabled']]);
 await start(processArgs);let s=await until(s=>s.session_feed.health==='ready'&&s.usage_summary.records===14);assert.ok(s.session_feed.nodes.every(n=>n.harness==='codex'));await stop();
 await start(allArgs);s=await until(s=>s.session_feed.health==='ready'&&s.usage_summary.records===27);
 assert.equal(s.session_feed.partitions.length,4);assert.equal(s.task_observation.tasks.length,7);
 assert.equal(s.usage_summary.by_module.find(x=>x.key==='kimi-code').known_token_sum,185);
 assert.equal(s.usage_summary.by_module.find(x=>x.key==='dsh').known_token_sum,23840);
 assert.equal(s.usage_summary.by_module.find(x=>x.key==='minimax-code').known_token_sum,81737);
 assert.ok(s.task_observation.project_bindings.some(b=>b.harness==='kimi-code'));
 assert.ok(!s.task_observation.capable_modules.includes('kimi-code')&&!s.task_observation.capable_modules.includes('minimax-code'));
 assert.ok(s.task_observation.project_bindings.some(b=>b.harness==='minimax-code'));
 assert.ok(s.usage_summary.truncated);await stop();
 const installed=path.join(dir,'data/native-sessions/minimax-code-linux-session-adapter');fs.chmodSync(installed,0o700);const b=fs.readFileSync(installed);b[80]^=1;fs.writeFileSync(installed,b);fs.chmodSync(installed,0o500);
 await start(allArgs);s=await until(s=>s.session_feed.health==='degraded'&&s.module_catalog.find(m=>m.id==='minimax-code')?.session_module_status==='corrupt_or_unsafe'&&s.usage_summary.records===19);
 assert.ok(s.session_feed.partitions.filter(p=>p.id!=='minimax-code').every(p=>p.health==='ready'));await stop();
 assert.equal(run('uninstall-session','minimax-code').removed,true);assert.equal(run('list-sessions').find(s=>s.id==='dsh').state,'installed_disabled');assert.ok(!fs.existsSync(installed));
 console.log(JSON.stringify({native_companions:['dsh','kimi-code','minimax-code'],default_installed_disabled:14,four_independent_producers:27,minimax_known_tokens:81737,copied_usage_partial:true,minimax_task_attribution:'unknown',tampered_minimax_did_not_stop_other_three:true,uninstall_isolated:true,model_calls:0}));
}finally{await stop();fs.rmSync(temp,{recursive:true,force:true});}
