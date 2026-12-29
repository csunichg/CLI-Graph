// Exercise the exact newly built slim core in a disposable copy, without
// accessing any real CLI state, running a model, or contacting a release URL.
import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';import {spawn} from 'node:child_process';import {once} from 'node:events';
const [fullArg,slimArg,platform]=process.argv.slice(2);assert.ok(fullArg&&slimArg&&['linux-x64','win32-x64'].includes(platform));assert.equal(platform,process.platform+'-'+process.arch);
const full=path.resolve(fullArg),slim=path.resolve(slimArg);
for(const p of [full,slim])assert.ok(fs.statSync(path.join(p,'core','scripts','migrate-selection.mjs')).isFile());
const pinnedTag=JSON.parse(fs.readFileSync(path.join(slim,'core','modules','remote-process-release-v1.json'),'utf8')).release_tag;
assert.equal(pinnedTag,JSON.parse(fs.readFileSync(path.join(full,'core','modules','remote-process-release-v1.json'),'utf8')).release_tag);
for(const n of ['process-dlc','dsh-session','kimi-code-session','minimax-code-session']){assert.ok(fs.existsSync(path.join(full,n)));assert.equal(fs.existsSync(path.join(slim,n)),false);}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cli-graph-slim-test-')),core=path.join(temp,'core'),home=path.join(temp,'home');fs.mkdirSync(home);
let child;
try{
 fs.cpSync(path.join(slim,'core'),core,{recursive:true});
 const old=path.join(temp,'old-core');fs.cpSync(path.join(full,'core'),old,{recursive:true});
 const env={};for(const [k,v] of Object.entries(process.env))if(['SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT','TEMP','TMP'].includes(k.toUpperCase()))env[k]=v;
 Object.assign(env,{PATH:'',HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home});
 const node=platform==='win32-x64'?path.join(core,'tools','node','node.exe'):process.execPath,entry=platform==='win32-x64'?'graph/windows-core-server.mjs':'graph/core-server.mjs';
 const {ConsumerPreferences}=await import(pathToFileURL(path.join(old,'modules','consumer-preferences.mjs')).href);
 new ConsumerPreferences(old).save(['codex','dsh']);
 const {migrateSelection}=await import(pathToFileURL(path.join(core,'scripts','migrate-selection.mjs')).href);
 assert.equal(migrateSelection({from:old,to:core}).state,'ready_to_import');assert.equal(fs.existsSync(path.join(core,'data')),false);
 assert.equal(migrateSelection({from:old,to:core,apply:true}).state,'imported_selection_only');
 assert.deepEqual(new ConsumerPreferences(old).read(),['codex','dsh']);
 const verifyMigration=spawn(node,[entry,'--consumer','--tray-control'],{cwd:core,env,stdio:['pipe','pipe','ignore'],windowsHide:true});
 const migrationDone=once(verifyMigration,'close');
 try{
  const u=await new Promise((resolve,reject)=>{let s='';const t=setTimeout(()=>reject(Error('MIGRATED_CORE_TIMEOUT')),12000);verifyMigration.stdout.on('data',b=>{s+=b;const m=s.match(/GRAPH_READY (http:\/\/[^\r\n]+)\r?\n/);if(m){clearTimeout(t);resolve(new URL(m[1]));}});verifyMigration.once('error',e=>{clearTimeout(t);reject(e);});verifyMigration.once('close',c=>{clearTimeout(t);reject(Error('MIGRATED_CORE_EXIT '+c));});});
  const r=await fetch(u.origin+'/api/graph',{headers:{'X-Graph-Token':u.hash.slice(1),Origin:u.origin}});assert.equal(r.status,200);const g=await r.json();
  assert.equal(g.consumer.started,true);assert.equal(g.consumer.preference_state,'remembered');assert.equal(g.monitor_control.paused,true);assert.equal(g.monitor_control.generation,0);assert.deepEqual(g.process_streams,[]);
  assert.deepEqual(g.consumer.guide.selected,['codex','dsh']);assert.deepEqual(g.consumer.guide.enabled,['codex']);assert.deepEqual(g.consumer.guide.unavailable,['dsh']);assert.equal(g.monitor_mode.mode,'basic');
 }finally{verifyMigration.stdin.end();const timer=setTimeout(()=>verifyMigration.kill(),2500);await migrationDone;clearTimeout(timer);}
 // Remove only synthetic settings in the disposable copy so original first-run
 // smoke assertions remain meaningful. Never clean actual installation state.
 fs.rmSync(path.join(core,'data'),{recursive:true,force:true});
 child=spawn(node,[entry,'--consumer','--tray-control'],{cwd:core,env,stdio:['pipe','pipe','ignore'],windowsHide:true});
 const exited=once(child,'close');try{
  const url=await new Promise((resolve,reject)=>{let s='';const t=setTimeout(()=>reject(Error('SLIM_CORE_READINESS_TIMEOUT')),12000);child.stdout.on('data',b=>{s+=b;const m=s.match(/GRAPH_READY (http:\/\/[^\r\n]+)\r?\n/);if(m){clearTimeout(t);resolve(new URL(m[1]));}});child.once('error',e=>{clearTimeout(t);reject(e);});child.once('close',c=>{clearTimeout(t);reject(Error('SLIM_CORE_EXITED '+c));});});
  const headers={'X-Graph-Token':url.hash.slice(1),Origin:url.origin},get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers});assert.equal(r.status,200);return r.json();};
  const first=await get();assert.equal(first.consumer.started,false);assert.equal(first.monitor_control.paused,true);assert.equal(first.monitor_control.generation,0);assert.deepEqual(first.process_streams,[]);assert.ok(first.consumer.entries.every(e=>e.launcher_status==='launcher_not_found_on_path'));assert.ok(first.consumer.entries.filter(e=>e.id!=='codex').every(e=>e.remote_dlc.available===(pinnedTag!==null)&&(!pinnedTag||e.remote_dlc.release===pinnedTag&&e.remote_dlc.platform===platform))); assert.equal((await fetch(url.origin+'/api/consumer/guide/none',{method:'POST',headers})).status,200);
  const after=await get();assert.equal(after.consumer.started,true);assert.equal(after.monitor_control.paused,true);assert.equal(after.monitor_control.generation,0);assert.ok(after.monitor_mode.choices.every(c=>!c.process_enabled));assert.equal(after.monitor_mode.mode,'basic');
 }finally{child.stdin.end();const timer=setTimeout(()=>child.kill(),2500);await exited;clearTimeout(timer);child=null;}
 // Run the packaged module loaders against exact descriptors/companions from
 // the verified full candidate, using a simulated official asset response only.
 const load=async name=>import(pathToFileURL(path.join(core,'modules',name)).href);
 const {ConsumerSetup}=await load('consumer-setup.mjs'),{RemoteProcessDlc}=await load('remote-process-dlc.mjs'),{readOnlyCliCatalog}=await load('cli-help.mjs'),{RemoteNativeSessionDlc}=await load('remote-native-session.mjs'),{encodeNativeSession}=await load('native-session-envelope.mjs');
 let requests=0,starts=0;const tag=pinnedTag||'v0.5.5-preview';
 const releaseOrigin='https://github.com/csunichg/CLI-Graph/releases/download/'+tag+'/';
 const setup=new ConsumerSetup(core,{catalog:()=>readOnlyCliCatalog({pathValue:''}),configureScope:()=>{},onStart:()=>{starts++;},remoteFactory:store=>new RemoteProcessDlc(store,{releaseTag:tag,fetchFn:async url=>{requests++;assert.equal(url,releaseOrigin+'CLI-Graph-Process-dsh-'+store.entry('dsh').version+'-'+platform+'.dlc.json');return new Response(fs.readFileSync(path.join(full,'process-dlc',store.entry('dsh').filename)));}})});
 setup.startGuided([]);assert.equal(setup.snapshot().entries.find(e=>e.id==='dsh').remote_dlc.available,true);assert.equal((await setup.downloadModule('dsh')).status,'installed_disabled');assert.equal(starts,0);assert.equal(setup.snapshot().entries.find(e=>e.id==='dsh').module,'installed_disabled');
 const store=platform==='win32-x64'?new (await load('windows-session-store.mjs')).WindowsSessionStore(core):new (await load('native-session-store.mjs')).NativeSessionStore(core);
 const native=new RemoteNativeSessionDlc(store,{releaseTag:tag,fetchFn:async url=>{requests++;assert.equal(url,releaseOrigin+native.plan('dsh').asset);return new Response(encodeNativeSession(store.entry('dsh'),platform,n=>fs.readFileSync(path.join(full,'dsh-session',n))));}});
 assert.equal(native.plan('dsh').available,true);assert.equal((await native.install('dsh')).status,'installed_disabled');assert.equal(store.status('dsh').state,'installed_disabled');assert.equal(requests,2);assert.equal(starts,0);
 console.log(JSON.stringify({slim_package:true,migrated_selection_relaunch_paused:true,platform,real_packaged_core_paused:true,no_vendor_cli:true,no_account:true,exact_process_and_native_bytes_mock_downloaded:true,installed_disabled:true,model_calls:0,real_network:false}));
}finally{if(child)child.kill();fs.rmSync(temp,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
