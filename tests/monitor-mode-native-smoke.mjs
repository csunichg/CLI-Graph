// Actual Linux packaged native adapter with authored synthetic Kimi-only wire.
// All vendor-specific HOME variables point into a fresh test directory.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
const core=path.resolve(process.argv[2]),temp=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-native-scope-')),home=path.join(temp,'home');fs.mkdirSync(home);
const kimi=path.join(home,'.kimi-code/sessions/wd_graph_fixture_0123456789ab/session-graph-fixture/agents/main/wire.jsonl');
fs.mkdirSync(path.dirname(kimi),{recursive:true});
const now=Date.now(),usage={inputOther:1037,inputCacheRead:12544,inputCacheCreation:0,output:44},rows=[
 {type:'metadata',protocol_version:'1.5',created_at:now-5000},
 {type:'turn.prompt',time:now-4000,agentId:'main',turnId:1},
 {type:'llm.request',time:now-3500,agentId:'main',provider:'fixture',model:'fixture-model',kind:'loop'},
 {type:'usage.record',time:now-3000,agentId:'main',model:'fixture-model',usage},
 {type:'context.append_message',time:now-3000,agentId:'main',message:{role:'assistant',id:'fixture-1',content:[],toolCalls:[],usage}},
 {type:'context.append_loop_event',time:now-3000,agentId:'main',event:{type:'step.end',uuid:'fixture-step',messageId:'fixture-1',turnId:'1',step:1,finishReason:'completed',usage}}
];
fs.writeFileSync(kimi,rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
for(const vendor of ['.codex','.dsh','.minimax','.minimax-work'])fs.mkdirSync(path.join(home,vendor));
const env={PATH:path.dirname(process.execPath)+':/usr/bin:/bin',HOME:home,CODEX_HOME:path.join(home,'.codex'),DSH_HOME:path.join(home,'.dsh'),KIMI_CODE_HOME:path.join(home,'.kimi-code'),MINIMAX_DATA_DIR:path.join(home,'.minimax'),MAVIS_DATA_DIR:path.join(home,'.minimax-work'),LANG:'C',TZ:'UTC'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let graph;
try{
 graph=spawn(process.execPath,['graph/core-server.mjs','--consumer','--duration','60'],{cwd:core,env,stdio:['ignore','pipe','pipe']});
 const url=await new Promise((res,rej)=>{let s='';graph.stdout.on('data',b=>{s+=b;const m=s.match(/GRAPH_READY (http[^\n]+)/);if(m)res(new URL(m[1]));});graph.once('error',rej);graph.once('exit',()=>rej(Error('GRAPH_START_FAILED')));});
 graph.stderr.resume();
 const headers={Origin:url.origin,'X-Graph-Token':url.hash.slice(1)},get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers:{'X-Graph-Token':headers['X-Graph-Token']}});assert.equal(r.status,200);return r.json();};
 const post=async(u,p)=>{const r=await fetch(url.origin+u,{method:'POST',headers:{...headers,...(p?{'Content-Type':'application/json'}:{})},...(p?{body:JSON.stringify(p)}:{})});if(r.status!==200)throw Error('POST '+u+' '+r.status+' '+await r.text());return r.json();};
 const until=async pred=>{for(let i=0;i<80;i++){const s=await get();if(pred(s))return s;await sleep(125);}throw Error('NATIVE_SCOPE_TIMEOUT');};
 let s=await get();assert.equal(s.monitor_control.generation,0);assert.equal(s.monitor_mode.mode,'basic');assert.equal(s.consumer.started,false);
 await post('/api/consumer/start');await until(s=>s.consumer.started&&s.process_streams.length>0);
 await post('/api/consumer/enable/kimi-code');
 await post('/api/monitor/session-install/kimi-code');
 s=await get();assert.equal(s.monitor_mode.mode,'basic');assert.equal(s.session_feed.health,'disabled');
 await post('/api/monitor/mode',{mode:'detailed',session_modules:['kimi-code'],consent:'local_session_metadata_v1'});
 s=await until(s=>s.session_feed.health==='ready'&&s.usage_summary?.records===1);
 assert.deepEqual(s.monitor_mode.session_modules,['kimi-code']);assert.deepEqual(s.usage_summary.by_module.map(m=>m.key),['kimi-code']);
 assert.equal(s.usage_summary.known_token_sum,13625);assert.equal(s.usage_summary.counts.cache_read,12544);
 assert.ok(s.session_feed.nodes.every(n=>n.harness==='kimi-code'));assert.equal(s.task_observation.tasks.length,0);assert.deepEqual(s.diagnostics.session_partitions.map(p=>p.id),['kimi-code']);
 await post('/api/monitor/mode',{mode:'basic'});
 s=await until(s=>s.monitor_mode.mode==='basic'&&s.session_feed.health==='disabled'&&s.usage_summary===null);
 assert.equal(s.task_observation,null);assert.equal(s.history_retention.enabled,false);
 console.log(JSON.stringify({actual_linux_native:true,synthetic_fixture:true,installed_local_disabled:true,only_selected_native_partition:true,token_exact:13625,basic_stops_reader_and_clears:true,model_calls:0}));
}finally{if(graph&&graph.exitCode===null&&graph.signalCode===null){const done=once(graph,'close');graph.kill('SIGINT');await done;}fs.rmSync(temp,{recursive:true,force:true});}
