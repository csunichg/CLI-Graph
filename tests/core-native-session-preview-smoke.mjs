// Actual packaged Linux x64 Codex-only native session core. DSH companion
// installation is local and explicitly disabled until separate opt-in.
// All reads point to isolated copies of public upstream fixtures.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn,execFileSync} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const root=path.resolve('.'),artifact=path.join(root,'dist/core-linux-x64-session-preview'),companion=path.join(root,'dist/dsh-linux-x64-session-preview'),dlc=path.join(root,'dist/dlc/dsh-0.1.0.dlc.json');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'graph-native-session-core-')),dir=path.join(temp,'core'),home=path.join(temp,'home');
fs.cpSync(artifact,dir,{recursive:true});fs.mkdirSync(home);
for(const [src,dst] of [['codex','.codex'],['dsh','.dsh']])fs.cpSync(path.join(root,'upstream/agent-speed/spec/fixtures',src),path.join(home,dst),{recursive:true});
const manifest=fs.readFileSync(path.join(dir,'SHA256SUMS.txt'),'utf8').trim().split('\n');for(const line of manifest){const [expected,file]=line.split('  ');assert.equal(createHash('sha256').update(fs.readFileSync(path.join(dir,file))).digest('hex'),expected);}
assert.ok(fs.existsSync(path.join(dir,'build/codex-linux-session-adapter')));
assert.ok(!fs.existsSync(path.join(dir,'build/dsh-linux-session-adapter'))&&!fs.existsSync(path.join(dir,'build/modular-linux-session-exporter'))&&!fs.existsSync(path.join(dir,'modules/dlc')));
const env={PATH:process.env.PATH,HOME:home,CODEX_HOME:path.join(home,'.codex'),DSH_HOME:path.join(home,'.dsh'),LANG:'C',TZ:'UTC'};
let server,url;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function start(args){
 server=spawn(process.execPath,['graph/core-server.mjs','--duration','25',...args],{cwd:dir,env,stdio:['ignore','pipe','pipe']});
 url=await new Promise((res,rej)=>{let s='',err='';server.stderr.on('data',b=>err+=b);server.stdout.on('data',b=>{s+=b;const m=s.match(/GRAPH_READY (http[^\n]+)/);if(m)res(new URL(m[1]));});server.once('error',rej);server.once('exit',x=>rej(Error('server exit '+x+':'+err)));});
}
async function until(predicate){for(let i=0;i<50;i++){const r=await fetch(url.origin+'/api/graph',{headers:{'X-Graph-Token':url.hash.slice(1)}});assert.equal(r.status,200);const s=await r.json();if(predicate(s))return s;await sleep(200);}throw Error('SESSION_CORE_SNAPSHOT_TIMEOUT');}
async function stop(){if(server&&server.exitCode===null){const done=once(server,'close');server.kill('SIGINT');await done;}server=null;}
function runDlc(...args){return JSON.parse(execFileSync(process.execPath,['scripts/dlc.mjs',...args],{cwd:dir,env,encoding:'utf8'}));}
try{
 await start([]);let s=await until(s=>s.process_streams.length>0);assert.equal(s.session_feed.health,'disabled');await stop();
 await start(['--sessions','--remember-workspaces']);s=await until(s=>s.session_feed.health==='ready'&&s.usage_summary.records===14);
 assert.equal(s.task_observation.tasks.length,5);assert.ok(s.session_feed.nodes.every(n=>n.harness==='codex'));const project=s.task_observation.project_bindings[0].project_key;
 const alias=await fetch(url.origin+'/api/projects/alias',{method:'POST',headers:{Origin:url.origin,'X-Graph-Token':url.hash.slice(1),'Content-Type':'application/json'},body:JSON.stringify({project_key:project,alias:'本机示例项目'})});assert.equal(alias.status,200);await stop();
 assert.equal(runDlc('install','dsh',dlc).status,'installed_disabled');
 await start(['--dlc','dsh','--sessions','--session-dlc','dsh','--remember-workspaces']);s=await until(s=>s.session_feed.health==='degraded'&&s.module_catalog.find(m=>m.id==='dsh')?.session_module_status==='not_installed');
 assert.equal(s.usage_summary.records,14);assert.ok(s.session_feed.nodes.every(n=>n.harness==='codex'));await stop();
 assert.equal(runDlc('install-session','dsh',companion).status,'installed_disabled');assert.ok(fs.existsSync(path.join(dir,'data/native-sessions/dsh-linux-session-adapter')));
 await start(['--dlc','dsh','--sessions','--remember-workspaces']);s=await until(s=>s.session_feed.health==='ready'&&s.usage_summary.records===14);assert.ok(s.session_feed.nodes.every(n=>n.harness==='codex'));assert.deepEqual(s.project_preferences.aliases,[{project_key:project,alias:'本机示例项目'}]);await stop();
 await start(['--dlc','dsh','--sessions','--session-dlc','dsh','--remember-workspaces']);s=await until(s=>s.session_feed.health==='ready'&&s.usage_summary.records===17);
 assert.equal(s.task_observation.tasks.length,7);assert.equal(s.usage_summary.by_module.find(x=>x.key==='dsh').known_token_sum,23840);assert.equal(s.usage_summary.by_task.reduce((a,x)=>a+(x.known_token_sum||0),0),23840);assert.equal(s.module_catalog.find(m=>m.id==='dsh').session_module_status,'enabled_verified');await stop();
 const installed=path.join(dir,'data/native-sessions/dsh-linux-session-adapter');fs.chmodSync(installed,0o700);const bytes=fs.readFileSync(installed);bytes[80]^=1;fs.writeFileSync(installed,bytes);fs.chmodSync(installed,0o500);
 await start(['--dlc','dsh','--sessions','--session-dlc','dsh']);s=await until(s=>s.session_feed.health==='degraded'&&s.module_catalog.find(m=>m.id==='dsh')?.session_module_status==='corrupt_or_unsafe');
 assert.equal(s.usage_summary.records,14);assert.ok(s.session_feed.nodes.every(n=>n.harness==='codex'));await stop();
 assert.equal(runDlc('uninstall-session','dsh').removed,true);assert.ok(!fs.existsSync(installed));assert.ok(fs.existsSync(path.join(dir,'data/modules/dsh.dlc.json')));
 console.log(JSON.stringify({isolated_codex_core:true,default_session_collection_off:true,codex_fixture_usage_records:14,dsh_missing_disabled:true,local_native_install_disabled:true,explicit_dsh_enable:17,dsh_task_tokens:23840,stable_alias:true,tampered_companion_not_executed:true,other_module_healthy:true,safe_uninstall:true,model_calls:0}));
}finally{await stop();fs.rmSync(temp,{recursive:true,force:true});}
