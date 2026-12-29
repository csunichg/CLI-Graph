// Actual Linux packaged native process observer. Synthetic CLI-shaped timer
// only; no real vendor processes or session files. Welcome must delay capture.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
assert.equal(process.platform,'linux');
const core=path.resolve(process.argv[2]||'dist/core-linux-x64-session-preview'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'consumer-native-')),home=path.join(temp,'home');fs.mkdirSync(home);
const fixture=path.join(temp,'node_modules/@openai/codex/bin/codex.js');fs.mkdirSync(path.dirname(fixture),{recursive:true});fs.writeFileSync(fixture,'setInterval(()=>{},1000);');
const env={PATH:path.dirname(process.execPath)+':/usr/bin:/bin',HOME:home,LANG:'C',TZ:'UTC',CODEX_HOME:path.join(home,'.codex')};
let graph,child;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function stop(p){if(p&&p.exitCode===null&&p.signalCode===null){const done=once(p,'close');p.kill('SIGTERM');await done;}}
try{
 child=spawn(process.execPath,[fixture],{env,stdio:'ignore'});
 graph=spawn(process.execPath,['graph/core-server.mjs','--consumer','--duration','25'],{cwd:core,env,stdio:['ignore','pipe','pipe']});
 const url=await new Promise((resolve,reject)=>{let s='';graph.stdout.on('data',b=>{s+=b.toString();const m=s.match(/GRAPH_READY (http[^\n]+)/);if(m)resolve(new URL(m[1]));});graph.once('error',reject);graph.once('exit',()=>reject(Error('CONSUMER_START_FAILED')));});
 const headers={'X-Graph-Token':url.hash.slice(1)},get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers});assert.equal(r.status,200);return r.json();};
 let s=await get();assert.equal(s.consumer.started,false);assert.equal(s.monitor_control.paused,true);assert.deepEqual(s.process_streams,[]);
 const started=await fetch(url.origin+'/api/consumer/start',{method:'POST',headers:{...headers,Origin:url.origin}});assert.equal(started.status,200);
 let seen=false;for(let i=0;i<50;i++){s=await get();if(s.process_streams?.flatMap(x=>x.nodes).some(n=>n.process?.pid===child.pid&&n.harness==='codex'&&n.status==='observed')){seen=true;break;}await sleep(100);}
 assert.ok(seen);assert.equal(s.consumer.started,true);assert.equal(s.monitor_control.paused,false);assert.equal(s.session_feed.health,'disabled');assert.equal(s.task_receipts.state,'disabled');assert.equal(s.history_retention.enabled,false);
 console.log(JSON.stringify({actual_packaged_linux:true,welcome_no_native_collection:true,confirmed_start_actual_pid_observed:true,model_calls:0,session_disabled:true,history_disabled:true}));
}finally{await stop(graph);await stop(child);fs.rmSync(temp,{recursive:true,force:true});}
