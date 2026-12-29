import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {nativeProcessPlan} from '../modules/native-process-plan.mjs';
import {modulePlan} from '../modules/registry.mjs';
import {ModularSnapshotAdapter} from '../collector/modular-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
const optional=['dsh','kimi-code','minimax-code'];
test('empty core and every independent vendor do not read Codex descriptors',()=>{
 for(const platform of ['linux','win32'])for(const dlcs of [[],...optional.map(id=>[id]),optional]){
  const visited=[];
  const p=nativeProcessPlan({platform,dlcs,codexEnabled:false,readFile:url=>{visited.push(url.pathname);assert.ok(!url.pathname.includes('/builtin/codex/'));return fs.readFileSync(url,'utf8');}});
  assert.deepEqual(p.enabled,[...dlcs].sort());assert.equal(visited.length,dlcs.length);assert.ok(!p.arguments.some(a=>a.includes('codex')));assert.deepEqual(p.catalog.filter(m=>m.enabled).map(m=>m.id).sort(),[...dlcs].sort());
  if(!dlcs.length)assert.deepEqual(p.arguments,[]);
 }
 assert.throws(()=>nativeProcessPlan({codexEnabled:'false'}),/INVALID_CODEX_SELECTION/);
 assert.deepEqual(nativeProcessPlan().enabled,['codex']);
 assert.equal(modulePlan({platform:'linux-x64',disabled:['codex']}).every(m=>!m.enabled),true);
 assert.throws(()=>modulePlan({platform:'linux-x64',enabled:['codex'],disabled:['codex']}));
});
test('single non-Codex adapter accepts exact scope and excludes disabled Codex targets',()=>{
 for(const platform of ['linux','windows'])for(const id of optional){
  const source=`cli-graph-${platform}-modular`;
  const a=new ModularSnapshotAdapter({host_id:'test-host',boot_id:'test-boot',source,enabledModules:[id],evidence_class:'synthetic'});
  const row=(h,pid)=>({pid,start_time_us:pid*1000,parent_pid:null,parent_start_time_us:null,harness:h,role:'target'});
  const snapshot={kind:'p0_process_snapshot',collector_instance_id:'test',sequence:1,snapshot_id:'test-1',observed_at_ms:1000,source,quality:'complete_os_listing',native_listing_complete:true,classification_degraded:false,scope:'module-scoped-v1',enabled_modules:[id],rows:[row(id,1),row('codex',2)]};
  assert.throws(()=>a.convert({...snapshot,enabled_modules:['codex',id]}),/UNEXPECTED_MODULE_SCOPE/);assert.equal(a.sequence,0);
  const g=new ReplayGraph();for(const e of a.convert(snapshot))g.apply(e);assert.deepEqual(g.snapshot()[0].nodes.map(n=>n.harness),[id]);assert.equal(g.snapshot()[0].health,'degraded');
 }
 assert.throws(()=>new ModularSnapshotAdapter({host_id:'test-host',boot_id:'test-boot',enabledModules:[]}));
});
test('actual core server entry point opens empty workbench without vendor launchers or native collector', {timeout:15000}, async()=>{
 const platform=process.platform;if(!['linux','win32'].includes(platform))return;
 const entry=platform==='win32'?'graph/windows-core-server.mjs':'graph/core-server.mjs';
 const env={};for(const [k,v] of Object.entries(process.env))if(['SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT','TEMP','TMP','HOME','USERPROFILE','APPDATA','LOCALAPPDATA'].includes(k.toUpperCase()))env[k]=v;env.PATH='';
 const child=spawn(process.execPath,[entry,'--without-codex','--consumer','--tray-control'],{env,stdio:['pipe','pipe','ignore'],windowsHide:true});
 const exited=once(child,'close');
 try{
  const url=await new Promise((resolve,reject)=>{let buf='';const deadline=setTimeout(()=>reject(Error('entry readiness timed out')),8000);const fail=e=>{clearTimeout(deadline);reject(e);};child.stdout.on('data',b=>{buf+=b;const m=buf.match(/GRAPH_READY (http:\/\/[^\r\n]+)\r?\n/);if(m){clearTimeout(deadline);resolve(new URL(m[1]));}});child.once('error',fail);child.once('close',code=>fail(Error('entry exited '+code)));});
  const token=url.hash.slice(1);assert.match(token,/^[0-9a-f]{64}$/);
  const headers={'X-Graph-Token':token};
  const get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers});assert.equal(r.status,200);return r.json();};
  assert.equal((await fetch(url.origin+'/')).status,200);let s=await get();assert.equal(s.monitor_control.paused,true);assert.equal(s.monitor_mode.choices.find(c=>c.id==='codex').process_enabled,false);
  const start=await fetch(url.origin+'/api/consumer/start',{method:'POST',headers:{...headers,Origin:url.origin}});assert.equal(start.status,200);
  s=await get();assert.deepEqual(s.module_catalog.filter(m=>m.enabled),[]);assert.deepEqual(s.process_streams,[]);assert.equal(s.diagnostics.process,null);assert.equal(s.session_feed.health,'disabled');assert.equal(s.usage_summary,null);
 }finally{child.stdin.end();const timer=setTimeout(()=>child.kill(),2000);await exited;clearTimeout(timer);}
});
