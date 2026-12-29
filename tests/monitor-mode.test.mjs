// In-app scope control with synthetic collectors only; no network vendor or private profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Feed} from '../collector/feed.mjs';
import {PausableProvider,ConsumerMonitorMode,LOCAL_SESSION_CONSENT} from '../collector/pausable-provider.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
function fixture(root){
 const calls=[];let fail=false,started=false,blocked=false,available=new Set(['dsh']);
 const factory=ids=>()=>({start(){calls.push(['start',...ids]);if(fail&&ids.length)throw Error('synthetic start failure');},stop(){calls.push(['stop',...ids]);},snapshot(){return {mode:'live_linux',process_streams:[],session_feed:{health:ids.length?'ready':'disabled',nodes:ids.map(harness=>({harness,status:'observed'}))},task_observation:ids.length?{tasks:[{marker:'synthetic'}]}:null,usage_summary:ids.length?{known_token_sum:31}:null};}});
 const basic=factory([]),provider=new PausableProvider(basic);provider.paused=true;
 const store={verifyBuiltin(){return 'verified';},status:id=>({state:available.has(id)?'installed_disabled':'not_installed'}),install(id){calls.push(['install',id]);available.add(id);}};
 const control=new ConsumerMonitorMode({root,provider,basicFactory:basic,sessionFactory:ids=>factory(ids)(),store,processEnabled:['dsh'],started:()=>started,blocked:()=>blocked});
 const setup={get started(){return started;},start(){started=true;provider.resume();return this.snapshot();},snapshot(){return {enabled:true,started};}};
 return {calls,provider,control,setup,fail:()=>{fail=true;},block:v=>{blocked=v;},available};
}
const detail=(...ids)=>({mode:'detailed',session_modules:ids,consent:LOCAL_SESSION_CONSENT});
test('consumer welcome, authenticated scope & exact consent, scoped no implicit Codex, no residual data',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-scope-')),f=fixture(tmp);
 const app=await startGraphServer(f.provider,{consumerSetup:f.setup,consumerMonitorMode:f.control,historyDirectory:tmp});
 const post=(url,body,opt={})=>fetch(app.origin+url,{method:'POST',headers:{Origin:app.origin,'X-Graph-Token':app.token,...(body?{'Content-Type':'application/json'}:{}),...opt},...(body?{body:JSON.stringify(body)}:{})});
 const get=()=>fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}}).then(r=>r.json());
 try{
  const pre=await get();assert.equal(pre.monitor_mode.mode,'basic');assert.equal(pre.monitor_control.paused,true);assert.equal(pre.monitor_control.generation,0);assert.deepEqual(f.calls,[]);
  assert.equal((await post('/api/monitor/resume')).status,409);
  assert.equal((await post('/api/monitor/mode',detail('dsh'))).status,409);
  assert.equal((await post('/api/history/enable/1')).status,409);
  assert.equal((await post('/api/consumer/start')).status,200);assert.deepEqual(f.calls,[['start']]);
  assert.equal((await post('/api/monitor/mode',detail('dsh'),{Origin:'http://example.invalid'})).status,403);
  assert.equal((await post('/api/monitor/mode',detail('dsh'),{'X-Graph-Token':'0'.repeat(64)})).status,403);
  for(const bad of [{mode:'detailed',session_modules:['codex']},detail(),detail('dsh','dsh'),detail('other'),{...detail('dsh'),path:'/forbidden'}])assert.equal((await post('/api/monitor/mode',bad)).status,409);
  assert.equal((await post('/api/monitor/mode',detail('kimi-code'))).status,409);
  assert.deepEqual(f.calls,[['start']]);
  assert.equal((await post('/api/history/enable/1')).status,409);
  assert.equal((await post('/api/history/enable/1',null,{'X-Monitor-Scope-Revision':'0'})).status,200);
  assert.equal((await get()).history_retention.enabled,true);
  assert.equal((await post('/api/monitor/mode',detail('dsh'))).status,200);
  assert.equal((await post('/api/history/enable/1',null,{'X-Monitor-Scope-Revision':'0'})).status,409);
  let s=await get();assert.deepEqual(s.monitor_mode.session_modules,['dsh']);assert.deepEqual(s.session_feed.nodes.map(n=>n.harness),['dsh']);assert.equal(s.usage_summary.known_token_sum,31);assert.equal(s.history_retention.enabled,false);assert.deepEqual(f.calls,[['start'],['stop'],['start','dsh']]);
  assert.equal((await post('/api/monitor/pause')).status,200);s=await get();assert.equal(s.usage_summary.state,'stale');
  assert.equal((await post('/api/monitor/mode',{mode:'basic'})).status,200);s=await get();assert.equal(s.monitor_mode.mode,'basic');assert.equal(s.monitor_control.paused,true);assert.equal(s.usage_summary,null);assert.equal(s.task_observation,null);assert.equal(s.session_feed.health,'disabled');
  assert.equal((await post('/api/monitor/resume')).status,200);s=await get();assert.equal(s.usage_summary,null);assert.equal(s.task_observation,null);assert.equal(s.session_feed.health,'disabled');
  assert.deepEqual(f.calls,[['start'],['stop'],['start','dsh'],['stop','dsh'],['start']]);
 }finally{await app.stop();fs.rmSync(tmp,{recursive:true,force:true});}
});
test('local fixed companion install stays disabled, invalid/busy requests rejected, failed start paused basic',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-scope-')),root=path.join(tmp,'core');fs.mkdirSync(root);fs.mkdirSync(path.join(tmp,'kimi-code-session'));fs.writeFileSync(path.join(tmp,'kimi-code-session','manifest.json'),'synthetic');
 const f=fixture(root);
 try{
  f.setup.start();f.block(true);assert.throws(()=>f.control.switch(detail('codex')),/MONITOR_NOT_READY/);
  assert.throws(()=>f.control.install('kimi-code'),/MONITOR_NOT_READY/);f.block(false);
  assert.throws(()=>f.control.install('bad'),/UNKNOWN_SESSION_MODULE/);
  assert.deepEqual(f.control.install('kimi-code'),{id:'kimi-code',state:'available'});
  assert.deepEqual(f.calls,[['start'],['install','kimi-code']]);assert.equal(f.control.snapshot().mode,'basic');
  assert.throws(()=>f.control.switch(detail('kimi-code')),/SESSION_SELECTION_UNAVAILABLE/);
  f.fail();const result=f.control.switch(detail('codex'));assert.equal(result.failed,true);assert.equal(result.mode,'basic');assert.equal(f.provider.paused,true);assert.deepEqual(f.provider.snapshot().session_feed.nodes,[]);
  f.provider.resume();assert.equal(f.provider.snapshot().session_feed.health,'disabled');
 }finally{f.provider.stop();fs.rmSync(tmp,{recursive:true,force:true});}
});

test('owned collector reconnect retries after exit and stops permanently on opt-out',async()=>{
 let received=0,lost=0;
 const f=new Feed({exe:process.execPath,dll:null,args:['-e','console.log(JSON.stringify({fixture:true}));'],env:{PATH:process.env.PATH},onMessage:doc=>{assert.equal(doc.fixture,true);received++;},onLost:()=>lost++});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));f.start();
 try{for(let i=0;i<30&&received<2;i++)await sleep(100);assert.ok(received>=2);assert.ok(lost>=1);assert.ok(f.diagnostics().restarts>=1);}
 finally{f.stop();}
 const at=received;await sleep(1350);assert.equal(received,at);assert.equal(f.running,false);
});
