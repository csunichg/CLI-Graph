// Real Windows packaged native collector scope test. Explicit fixtureHome
// is mandatory: no reads of any real Windows user profile.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {once} from 'node:events';
assert.equal(process.platform,'win32');
const core=path.resolve(process.argv[2]);assert.ok(fs.existsSync(path.join(core,'build/isolated-windows/codex/GraphSession-codex.dll')));
const load=rel=>import(pathToFileURL(path.join(core,rel)).href);
const temp=fs.mkdtempSync(path.join(core,'build','controlled-monitor-mode-')),home=path.join(temp,'home');fs.mkdirSync(home);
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

const {PausableProvider,ConsumerMonitorMode}=await load('collector/pausable-provider.mjs');
const {ModularWindowsLive}=await load('collector/modular-windows.mjs');
const {IsolatedWindowsDistribution}=await load('collector/isolated-windows-distribution.mjs');
const {ConsumerSetup}=await load('modules/consumer-setup.mjs');
const {WindowsSessionStore}=await load('modules/windows-session-store.mjs');
const {readOnlyCliCatalog}=await load('modules/cli-help.mjs');
const {startGraphServer}=await load('graph/local-http.mjs');
const dlcs=[],collectors=[];
const basicFactory=()=>new ModularWindowsLive({dlcs,installedOnly:true,sessionEnabled:false});
const provider=new PausableProvider(basicFactory);provider.paused=true;
const mode=new ConsumerMonitorMode({root:core,provider,basicFactory,sessionFactory:ids=>{
 const live=new IsolatedWindowsDistribution({dlcs,sessionDlcs:ids.filter(id=>id!=='codex'),sessionModules:ids,fixtureHome:home,cycleSeconds:40});
 collectors.push(live);return live;
},store:new WindowsSessionStore(core),processEnabled:dlcs,started:()=>consumer.started});
const consumer=new ConsumerSetup(core,{catalog:()=>readOnlyCliCatalog({pathValue:''}),onStart:()=>provider.resume(),enableModule:id=>mode.processModuleAdded(id)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const app=await startGraphServer(provider,{consumerSetup:consumer,consumerMonitorMode:mode});const url=new URL(app.url);
try{
 const headers={Origin:url.origin,'X-Graph-Token':url.hash.slice(1)},get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers:{'X-Graph-Token':headers['X-Graph-Token']}});assert.equal(r.status,200);return r.json();};
 const post=async(u,p)=>{const r=await fetch(url.origin+u,{method:'POST',headers:{...headers,...(p?{'Content-Type':'application/json'}:{})},...(p?{body:JSON.stringify(p)}:{})});if(r.status!==200)throw Error('POST '+u+' '+r.status+' '+await r.text());return r.json();};
 const until=async pred=>{for(let i=0;i<160;i++){const s=await get();if(pred(s))return s;await sleep(200);}throw Error('NATIVE_SCOPE_TIMEOUT');};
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
 console.log(JSON.stringify({actual_windows_native:true,synthetic_fixture:true,installed_local_disabled:true,only_selected_native_partition:true,token_exact:13625,basic_stops_reader_and_clears:true,model_calls:0}));

 assert.equal(collectors.length,1);assert.equal(collectors[0].feeds.size,1);assert.ok(collectors[0].feeds.has('kimi-code'));assert.equal(collectors[0].running,false);
}finally{await app.stop();await sleep(350);try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});}catch{}}
