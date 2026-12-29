import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import http from 'node:http';
import {ProjectPreferences} from '../telemetry/project-preferences.mjs';
import {ModularSessionFeed} from '../collector/modular-session-feed.mjs';
import {PausableProvider} from '../collector/pausable-provider.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
import {createHmac} from 'node:crypto';
const key='a'.repeat(64),other='b'.repeat(64);
function temporary(t){const tmp=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'cli-graph-prefs-'));t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));return path.join(tmp,'data');}
function nativeScope(scope='service_run'){
 return {kind:'p1_session_snapshot',collector_instance_id:'fixture',sequence:1,observed_at_ms:1000,state:'running',scope:'module-scoped-v1',enabled_modules:['codex'],observations:[{harness:'codex',session_key:other,phase:'idle'}],usage_truncated:false,usage_observations:[],task_capable_modules:['codex'],task_truncated:false,task_events:[],project_bindings:[{harness:'codex',session_key:other,project_key:key,evidence:'explicit_session_workspace'}],session_links:[],project_identity_scope:scope};
}
test('opt-in local preferences recreate same secret across runs, aliases for observed workspace only',t=>{
 const base=temporary(t),p=new ProjectPreferences(base),file=path.join(base,'workspace-preferences','local.json');
 assert.match(p.projectSalt,/^[a-f0-9]{64}$/);assert.equal(p.view([key]).aliases.length,0);
 p.setAlias(key,'我的项目',[key]);const reopened=new ProjectPreferences(base);
 assert.equal(reopened.projectSalt,p.projectSalt);assert.deepEqual(reopened.view([key]).aliases,[{project_key:key,alias:'我的项目'}]);assert.deepEqual(reopened.view([other]).aliases,[]);
 assert.equal(Object.hasOwn(reopened.view([key]),'project_salt'),false);
 assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).aliases[key],'我的项目');
 if(process.platform!=='win32')assert.equal(fs.statSync(file).mode&0o077,0);
 assert.throws(()=>p.setAlias(other,'not observed',[key]));
 for(const x of ['','   ','a/b','a\\b','a\n','a\u202e','x'.repeat(41),{},42])assert.throws(()=>p.setAlias(key,x,[key]));
 p.setAlias(key,null,[key]);assert.deepEqual(reopened.view([key]).aliases,[]);
});
test('scope defaults to rotating service identifiers and stable key uses separate salt',()=>{
 const s=new ModularSessionFeed();s.apply(nativeScope());assert.equal(s.taskObservation.project_identity_scope,'service_run');
 assert.throws(()=>new ModularSessionFeed().apply(nativeScope('device_local')),/UNEXPECTED_PROJECT_IDENTITY_SCOPE/);
 const stable=new ModularSessionFeed(['codex'],{projectIdentityScope:'device_local'});assert.throws(()=>stable.apply(nativeScope()),/UNEXPECTED_PROJECT_IDENTITY_SCOPE/);stable.apply(nativeScope('device_local'));
 assert.equal(stable.taskObservation.project_identity_scope,'device_local');
 const sign=(salt,s)=>createHmac('sha256',salt).update(s).digest('hex');
 assert.notEqual(sign('one','session\0x'),sign('two','session\0x'));
 assert.equal(sign('workspace-key','workspace\0x'),sign('workspace-key','workspace\0x'));
});
test('preference symlink and corrupt file fail closed',t=>{
 const base=temporary(t),p=new ProjectPreferences(base),file=path.join(base,'workspace-preferences','local.json');
 fs.writeFileSync(file,JSON.stringify({version:1,project_salt:'oops',aliases:{}}));assert.throws(()=>p.view([key]),/INVALID_PROJECT_PREFERENCES/);
 if(process.platform!=='win32'){fs.unlinkSync(file);const dst=path.join(base,'other.json');fs.writeFileSync(dst,'{}',{mode:0o600});fs.symlinkSync(dst,file);assert.throws(()=>new ProjectPreferences(base),/UNSAFE_PROJECT_PREFERENCES/);}
});
function request(app,{method='POST',route='/api/projects/alias',headers={},body=''}={}){
 return new Promise((resolve,reject)=>{const q=http.request(new URL(route,app.origin),{method,headers:{'Content-Length':Buffer.byteLength(body),...headers}},r=>{let data='';r.on('data',c=>data+=c);r.on('end',()=>resolve({status:r.statusCode,data}));});q.on('error',reject);q.end(body);});
}
test('authenticated local alias API, no key leakage, stale/paused/unknown workspaces rejected',async t=>{
 const base=temporary(t),prefs=new ProjectPreferences(base),make=()=>({start(){},stop(){},snapshot(){return {mode:'fixture',task_observation:{project_identity_scope:'device_local',connection_state:'current',project_bindings:[{project_key:key}]}};}});
 const provider=new PausableProvider(make,{projectPreferences:prefs});const app=await startGraphServer(provider);t.after(()=>app.stop());
 const safe={'Origin':app.origin,'X-Graph-Token':app.token,'Content-Type':'application/json'},payload=JSON.stringify({project_key:key,alias:'游戏'});
 assert.equal((await request(app,{headers:{...safe,Origin:'https://else.invalid'},body:payload})).status,403);
 assert.equal((await request(app,{headers:{...safe,'X-Graph-Token':other},body:payload})).status,401);
 assert.equal((await request(app,{headers:safe,body:JSON.stringify({project_key:other,alias:'no'})})).status,400);
 assert.equal((await request(app,{headers:safe,body:JSON.stringify({project_key:key,alias:'x',path:'/private'})})).status,400);
 const valid=await request(app,{headers:safe,body:payload});assert.equal(valid.status,200);assert.deepEqual(JSON.parse(valid.data).aliases,[{project_key:key,alias:'游戏'}]);assert.ok(!valid.data.includes(prefs.projectSalt));
 const graph=await request(app,{route:'/api/graph',method:'GET',headers:{'X-Graph-Token':app.token}});assert.equal(graph.status,200);assert.ok(!graph.data.includes(prefs.projectSalt));
 provider.pause();assert.equal((await request(app,{headers:safe,body:payload})).status,400);
 provider.resume();assert.deepEqual(provider.snapshot().project_preferences.aliases,[{project_key:key,alias:'游戏'}]);
 assert.equal((await request(app,{headers:safe,body:JSON.stringify({project_key:key,alias:null})})).status,200);
});
test('by default provider does not persist project identity',t=>{
 const base=temporary(t),p=new PausableProvider(()=>({start(){},stop(){},snapshot(){return {mode:'fixture'};}}));p.start();
 assert.deepEqual(p.snapshot().project_preferences,{enabled:false,identity_scope:'service_run',aliases:[]});assert.ok(!fs.existsSync(base));p.stop();
});

test('DSH standalone adapter scope is opt-in and cannot silently replace core',()=>{assert.throws(()=>new ModularSessionFeed(['dsh']));const f=new ModularSessionFeed(['dsh'],{standaloneDlc:true});assert.deepEqual(f.modules,['dsh']);assert.deepEqual(new ModularSessionFeed(['kimi-code'],{standaloneDlc:true}).modules,['kimi-code']);assert.deepEqual(new ModularSessionFeed(['minimax-code'],{standaloneDlc:true}).modules,['minimax-code']);assert.throws(()=>new ModularSessionFeed(['unreviewed'],{standaloneDlc:true}));});
test('Kimi explicit workspace binding is independent of lifecycle support',()=>{
 const f=new ModularSessionFeed(['kimi-code'],{standaloneDlc:true});
 const s={kind:'p1_session_snapshot',collector_instance_id:'fixture',sequence:1,observed_at_ms:1000,state:'running',scope:'module-scoped-v1',enabled_modules:['kimi-code'],observations:[{harness:'kimi-code',session_key:'a'.repeat(64),phase:'idle'}],usage_truncated:false,usage_observations:[],task_capable_modules:[],task_truncated:false,task_events:[],project_bindings:[{harness:'kimi-code',session_key:'a'.repeat(64),project_key:'b'.repeat(64),evidence:'explicit_session_workspace'}],session_links:[],project_identity_scope:'service_run'};
 assert.equal(f.apply(s),true);assert.equal(f.taskObservation.project_bindings.length,1);assert.equal(f.taskObservation.tasks.length,0);assert.equal(f.taskObservation.state,'not_supported');
 assert.throws(()=>f.apply({...s,sequence:2,project_bindings:[{...s.project_bindings[0],harness:'codex'}]}));
});
