import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawn} from 'node:child_process';import {once} from 'node:events';
import {ConsumerSetup} from '../modules/consumer-setup.mjs';
import {readOnlyCliCatalog} from '../modules/cli-help.mjs';
import {PausableProvider,ConsumerMonitorMode} from '../collector/pausable-provider.mjs';
const missing=()=>readOnlyCliCatalog({pathValue:''});
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'graph-guide-'));
test('first run skip stays local and paused; never silently enables a detected tool',()=>{
 const root=temp(),calls=[];try{
  const setup=new ConsumerSetup(root,{configureScope:ids=>calls.push(ids),onStart:()=>calls.push('observe'),catalog:()=>({...missing(),clis:missing().clis.map(c=>({...c,launcher_status:'launcher_found_version_unverified'}))}),fetchFn:()=>{throw Error('NETWORK_NOT_ALLOWED');}});
  assert.equal(setup.snapshot().guide_supported,true);assert.deepEqual(calls,[]);assert.throws(()=>setup.startGuided(['bogus']),/INVALID_GUIDED_SCOPE/);assert.throws(()=>setup.startGuided(['codex','codex']),/INVALID_GUIDED_SCOPE/);
  const state=setup.startGuided([]);assert.equal(state.started,true);assert.deepEqual(state.guide,{selected:[],enabled:[],unavailable:[]});assert.deepEqual(calls,[[]]);assert.deepEqual(fs.readdirSync(root),[]);assert.deepEqual(setup.startGuided(['codex']).guide,state.guide);assert.deepEqual(calls,[[]]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('selected adapters only; unavailable ones do not prevent entry; no login or network',()=>{
 const outer=temp(),root=path.join(outer,'core'),calls=[];fs.mkdirSync(root);try{
  const setup=new ConsumerSetup(root,{configureScope:ids=>calls.push(ids),onStart:()=>calls.push('observe'),catalog:missing,fetchFn:()=>{throw Error('NETWORK_NOT_ALLOWED');}});
  const state=setup.startGuided(['dsh']);assert.deepEqual(state.guide,{selected:['dsh'],enabled:[],unavailable:['dsh']});assert.deepEqual(calls,[[]]);assert.equal(state.started,true);
  const c=new ConsumerSetup(root,{configureScope:ids=>calls.push(ids),onStart:()=>calls.push('observe'),catalog:missing});assert.deepEqual(c.startGuided(['codex']).guide.enabled,['codex']);assert.deepEqual(calls,[[],['codex'],'observe']);
 }finally{fs.rmSync(outer,{recursive:true,force:true});}
});
test('guided selection installs only requested pinned local descriptor; Codex remains unselected',()=>{
 const outer=temp(),root=path.join(outer,'core'),packages=path.join(outer,'process-dlc'),calls=[];fs.mkdirSync(root);fs.mkdirSync(packages);try{
  for(const id of ['dsh','kimi-code']){const bytes=fs.readFileSync(path.resolve('dist/dlc/'+id+'-0.1.0.dlc.json'),'utf8');fs.writeFileSync(path.join(packages,id+'-0.1.0.dlc.json'),process.platform==='win32'?bytes.replace('linux-x64','win32-x64'):bytes);}
  const setup=new ConsumerSetup(root,{configureScope:ids=>calls.push(ids),onStart:()=>calls.push('observe'),catalog:missing,fetchFn:()=>{throw Error('NETWORK_NOT_ALLOWED');}});
  const state=setup.startGuided(['dsh']);assert.deepEqual(state.guide,{selected:['dsh'],enabled:['dsh'],unavailable:[]});assert.deepEqual(calls,[['dsh'],'observe']);assert.deepEqual(fs.readdirSync(path.join(root,'data','modules')),['dsh.dlc.json']);
 }finally{fs.rmSync(outer,{recursive:true,force:true});}
});
test('initial selection and later enable use the same scope; do not implicitly start paused provider',()=>{
 const root=temp(),dlcs=[],calls=[];let codex=true,started=false;try{
  const provider=new PausableProvider(()=>({start(){calls.push('start')},stop(){},snapshot(){return {process_streams:[],session_feed:{health:'disabled',nodes:[]}}}}));provider.paused=true;
  const mode=new ConsumerMonitorMode({root,provider,basicFactory:provider.factory,processEnabled:dlcs,codexEnabled:true,onCodexSelection:on=>{codex=on;},started:()=>started});
  mode.configureInitialScope([]);assert.equal(codex,false);assert.ok(mode.choices().every(c=>!c.process_enabled));started=true;assert.throws(()=>mode.configureInitialScope(['dsh']),/INVALID_GUIDED_SCOPE/);
  mode.processModuleAdded('dsh');mode.processModuleAdded('codex');assert.equal(codex,true);assert.deepEqual(dlcs,['dsh']);assert.equal(provider.paused,true);assert.deepEqual(calls,[]);assert.equal(mode.choices().find(c=>c.id==='codex').process_enabled,true);provider.stop();
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('actual consumer entry, guided route and same-origin safety; skip then enable without scan', {timeout:15000},async()=>{
 const platform=process.platform;if(!['linux','win32'].includes(platform))return;
 const root=temp(),entry=platform==='win32'?'graph/windows-core-server.mjs':'graph/core-server.mjs';const env={};for(const [k,v] of Object.entries(process.env))if(['SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT','TEMP','TMP'].includes(k.toUpperCase()))env[k]=v;Object.assign(env,{PATH:'',HOME:root,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root});
 const app=path.join(root,'app');fs.mkdirSync(app);for(const d of ['graph','collector','modules','ui','telemetry','correlator','protocol'])fs.cpSync(path.resolve(d),path.join(app,d),{recursive:true});
 const child=spawn(process.execPath,[entry,'--consumer','--tray-control'],{cwd:app,env,stdio:['pipe','pipe','ignore'],windowsHide:true});const exited=once(child,'close');
 try{
  const url=await new Promise((resolve,reject)=>{let buf='';const deadline=setTimeout(()=>reject(Error('entry readiness timed out')),8000);const fail=e=>{clearTimeout(deadline);reject(e);};child.stdout.on('data',b=>{buf+=b;const m=buf.match(/GRAPH_READY (http:\/\/[^\r\n]+)\r?\n/);if(m){clearTimeout(deadline);resolve(new URL(m[1]));}});child.once('error',fail);child.once('close',code=>fail(Error('entry exited '+code)));});
  const headers={'X-Graph-Token':url.hash.slice(1),Origin:url.origin};const get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers});assert.equal(r.status,200);return r.json();};const post=(route,h=headers,body)=>fetch(url.origin+'/api/consumer/'+route,{method:'POST',headers:h,...(body?{body}:{})});
  assert.equal((await get()).consumer.guide_supported,true);assert.equal((await post('guide/none',{})).status,403);assert.equal((await post('guide/none',headers,'x')).status,400);assert.equal((await post('guide/unknown')).status,400);assert.equal((await post('guide/codex,codex')).status,409);assert.equal((await get()).consumer.started,false);
  assert.equal((await post('guide/none')).status,200);let s=await get();assert.equal(s.consumer.started,true);assert.equal(s.monitor_control.paused,true);assert.deepEqual(s.process_streams,[]);assert.ok(s.monitor_mode.choices.every(c=>!c.process_enabled));
  assert.equal((await post('enable/codex')).status,200);s=await get();assert.equal(s.monitor_control.paused,true);assert.equal(s.monitor_mode.choices.find(c=>c.id==='codex').process_enabled,true);assert.deepEqual(s.process_streams,[]);
 }finally{child.stdin.end();const timer=setTimeout(()=>child.kill(),2000);await exited;clearTimeout(timer);fs.rmSync(root,{recursive:true,force:true});}
});
