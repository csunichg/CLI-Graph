import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import {once} from 'node:events';
import {ConsumerPreferences} from '../modules/consumer-preferences.mjs';
import {ConsumerSetup} from '../modules/consumer-setup.mjs';
import {PausableProvider,ConsumerMonitorMode} from '../collector/pausable-provider.mjs';
import {readOnlyCliCatalog} from '../modules/cli-help.mjs';
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'graph-preferences-'));
const drop=p=>fs.rmSync(p,{recursive:true,force:true,maxRetries:3,retryDelay:100});
const prefsFile=root=>path.join(root,'data','consumer-preferences','selection.json');
const missing=()=>readOnlyCliCatalog({pathValue:''});
test('preferences read-only until first selection; exact bounded schema and atomic replacement',()=>{
 const root=tmp();try{
  const p=new ConsumerPreferences(root);assert.equal(p.read(),null);assert.deepEqual(fs.readdirSync(root),[]);
  p.save(['dsh']);p.save([]);assert.deepEqual(p.read(),[]);const file=prefsFile(root);assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),{version:1,completed:true,selected:[]});
  for(const ids of [['codex','codex'],['unknown'],[{apiKey:'synthetic'}]])assert.throws(()=>p.save(ids));
  assert.deepEqual(p.read(),[]);assert.deepEqual(fs.readdirSync(path.dirname(file)),['selection.json']);
  if(process.platform!=='win32'){assert.equal(fs.statSync(file).mode&0o077,0);fs.chmodSync(file,0o644);assert.throws(()=>p.read());assert.throws(()=>p.save(['codex']));}
 }finally{drop(root);}
});
test('invalid or linked preferences never applied or replaced',()=>{
 const root=tmp();try{
  const p=new ConsumerPreferences(root);p.save([]);const file=prefsFile(root);
  for(const content of ['{',JSON.stringify({version:1,completed:true,selected:['codex'],api_key:'synthetic'}),'x'.repeat(1025)]){
   fs.writeFileSync(file,content);assert.throws(()=>p.read());assert.throws(()=>p.save(['codex']));assert.equal(fs.readFileSync(file,'utf8'),content);
  }
  fs.unlinkSync(file);const outside=path.join(root,'outside');fs.writeFileSync(outside,'unchanged',{mode:0o600});fs.linkSync(outside,file);assert.throws(()=>p.read());assert.throws(()=>p.save([]));assert.equal(fs.readFileSync(outside,'utf8'),'unchanged');fs.unlinkSync(file);
  if(process.platform!=='win32'){fs.symlinkSync(outside,file);assert.throws(()=>p.read());assert.throws(()=>p.save([]));assert.equal(fs.readFileSync(outside,'utf8'),'unchanged');fs.unlinkSync(file);const folder=path.dirname(file);fs.rmdirSync(folder);fs.symlinkSync(root,folder);assert.throws(()=>p.read());assert.throws(()=>p.save([]));}
 }finally{drop(root);}
});
test('restore only installed adapters, not bundled or missing; errors fail closed',()=>{
 const outer=tmp(),root=path.join(outer,'core');fs.mkdirSync(root);try{
  const bundled=path.join(outer,'process-dlc');fs.mkdirSync(bundled);let descriptor=fs.readFileSync('dist/dlc/dsh-0.1.0.dlc.json','utf8');if(process.platform==='win32')descriptor=descriptor.replace('linux-x64','win32-x64');fs.writeFileSync(path.join(bundled,'dsh-0.1.0.dlc.json'),descriptor);
  const p=new ConsumerPreferences(root);p.save(['codex','dsh']);const calls=[];const make=()=>new ConsumerSetup(root,{preferences:p,configureScope:ids=>calls.push(ids),onStart:()=>calls.push('start'),catalog:missing,fetchFn:()=>{throw Error('NETWORK_NOT_ALLOWED');}});
  const setup=make();setup.restore();assert.deepEqual(setup.snapshot().guide,{selected:['codex','dsh'],enabled:['codex'],unavailable:['dsh']});assert.equal(setup.snapshot().preference_state,'remembered');assert.deepEqual(calls,[['codex']]);assert.equal(fs.existsSync(path.join(root,'data','modules')),false);
  fs.writeFileSync(prefsFile(root),'broken');const corrupt=make();corrupt.restore();assert.equal(corrupt.started,false);assert.equal(corrupt.snapshot().preference_state,'unavailable');assert.deepEqual(calls.at(-1),[]);corrupt.startGuided([]);assert.equal(corrupt.started,true);assert.equal(corrupt.snapshot().preference_state,'unavailable');assert.equal(fs.readFileSync(prefsFile(root),'utf8'),'broken');
 }finally{drop(outer);}
});
test('reopen while paused clears detailed scope, requires fresh explicit selection, never starts scan',()=>{
 const root=tmp();try{
  const calls=[],dlcs=[];let codex=true,setup;const factory=()=>({start(){calls.push('start');},stop(){},snapshot(){return {process_streams:[]};}});
  const p=new ConsumerPreferences(root);p.save(['codex']);const provider=new PausableProvider(factory);provider.paused=true;
  const mode=new ConsumerMonitorMode({root,provider,basicFactory:factory,processEnabled:dlcs,codexEnabled:codex,onCodexSelection:on=>{codex=on;},started:()=>setup?.started});
  setup=new ConsumerSetup(root,{preferences:p,configureScope:ids=>mode.configureInitialScope(ids),reopenScope:()=>mode.reopenGuide(),enableModule:id=>mode.processModuleAdded(id),onStart:()=>provider.resume(),catalog:missing});setup.restore();assert.equal(codex,true);assert.deepEqual(calls,[]);
  provider.resume();assert.throws(()=>setup.reopen(),/GUIDE_PAUSE_REQUIRED/);provider.pause();mode.selected=['codex'];assert.equal(setup.reopen().started,false);assert.deepEqual(mode.selected,[]);assert.equal(codex,false);assert.deepEqual(p.read(),['codex']);setup.startGuided([]);assert.deepEqual(p.read(),[]);assert.deepEqual(calls,['start']);assert.equal(provider.paused,true);setup.enable('codex');assert.deepEqual(p.read(),['codex']);assert.equal(provider.paused,true);provider.stop();
 }finally{drop(root);}
});
test('actual relaunch restores paused selection, explicit flags session-only, invalid file safe fallback',{timeout:20000},async()=>{
 if(!['linux','win32'].includes(process.platform))return;
 const outer=tmp(),app=path.join(outer,'core');fs.mkdirSync(app);for(const d of ['graph','collector','modules','ui','telemetry','correlator','protocol'])fs.cpSync(path.resolve(d),path.join(app,d),{recursive:true});
 const entry=process.platform==='win32'?'graph/windows-core-server.mjs':'graph/core-server.mjs';
 const env={};for(const [k,v] of Object.entries(process.env))if(['SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT','TEMP','TMP'].includes(k.toUpperCase()))env[k]=v;Object.assign(env,{PATH:'',HOME:outer,USERPROFILE:outer,APPDATA:outer,LOCALAPPDATA:outer});
 async function run(args,fn){const child=spawn(process.execPath,[entry,'--consumer','--tray-control',...args],{cwd:app,env,stdio:['pipe','pipe','ignore'],windowsHide:true});const exited=once(child,'close');
  try{const url=await new Promise((resolve,reject)=>{let b='';const t=setTimeout(()=>reject(Error('readiness timeout')),8000);child.stdout.on('data',c=>{b+=c;const m=b.match(/GRAPH_READY (http:\/\/[^\r\n]+)\r?\n/);if(m){clearTimeout(t);resolve(new URL(m[1]));}});child.once('error',e=>{clearTimeout(t);reject(e);});child.once('close',c=>{clearTimeout(t);reject(Error('early exit '+c));});});
   const headers={'X-Graph-Token':url.hash.slice(1),Origin:url.origin};const get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers});assert.equal(r.status,200);return r.json();};const post=async(route,h=headers)=>fetch(url.origin+'/api/consumer/'+route,{method:'POST',headers:h});await fn(get,post);
  }finally{child.stdin.end();const timer=setTimeout(()=>child.kill(),2000);await exited;clearTimeout(timer);}
 }
 try{
  await run([],async(get,post)=>{assert.equal((await get()).consumer.started,false);assert.equal((await post('guide/none')).status,200);assert.equal((await post('enable/codex')).status,200);assert.deepEqual((await get()).process_streams,[]);});
  await run([],async(get,post)=>{const s=await get();assert.equal(s.consumer.started,true);assert.equal(s.consumer.preference_state,'remembered');assert.equal(s.monitor_control.paused,true);assert.equal(s.monitor_control.generation,0);assert.deepEqual(s.process_streams,[]);assert.deepEqual(s.consumer.guide.enabled,['codex']);assert.equal((await post('guide/reopen',{})).status,403);assert.equal((await post('guide/reopen')).status,200);assert.equal((await get()).consumer.started,false);assert.equal((await post('guide/none')).status,200);});
  await run(['--without-codex'],async(get,post)=>{assert.equal((await get()).consumer.preference_state,'session_only');assert.equal((await post('guide/none')).status,200);assert.equal((await post('enable/codex')).status,200);});assert.deepEqual(new ConsumerPreferences(app).read(),[]);
  fs.writeFileSync(prefsFile(app),'invalid');await run([],async(get,post)=>{const s=await get();assert.equal(s.consumer.preference_state,'unavailable');assert.equal(s.consumer.started,false);assert.equal(s.monitor_control.paused,true);assert.ok(s.monitor_mode.choices.every(c=>!c.process_enabled));assert.equal((await post('guide/none')).status,200);});
 }finally{drop(outer);}
});
