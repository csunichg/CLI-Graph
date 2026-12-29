// Stable anonymous project keys only, private settings and short-lived
// pseudonyms tested on isolated public fixture copies, not real user sessions.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import assert from 'node:assert/strict';
import {root} from '../collector/feed.mjs';import {ModularSessionFeed} from '../collector/modular-session-feed.mjs';import {ProjectPreferences} from '../telemetry/project-preferences.mjs';
import {ModularLinuxLive} from '../collector/modular-linux.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';import {startGraphServer} from '../graph/local-http.mjs';
if(process.platform!=='linux')throw Error('LINUX_FIXTURE_TEST_ONLY');
const build=path.join(root,'build'),fix=path.join(root,'upstream','agent-speed','spec','fixtures');
const tmp=fs.mkdtempSync(path.join(build,'project-public-fixture-'));
const home=path.join(tmp,'home'),prefs=new ProjectPreferences(path.join(tmp,'data'));fs.mkdirSync(home);
const modules=['codex','dsh'];
let app;
try{
 for(const [src,dst] of [['codex','.codex'],['dsh','.dsh']])fs.cpSync(path.join(fix,src),path.join(home,dst),{recursive:true,errorOnExist:true});
 const shared={PATH:process.env.PATH,HOME:home,USERPROFILE:home,DOTNET_CLI_HOME:home,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',LANG:'C',TZ:'UTC',CODEX_HOME:path.join(home,'.codex'),DSH_HOME:path.join(home,'.dsh')};
 const cmd=[
 ['linux-native',path.join(build,'modular-linux-session-exporter'),[]],
 ['windows-csharp-on-linux',path.join(build,'dotnet-sdk','dotnet'),[path.join(build,'modular-windows-session','ModularWindowsSessionProbe.dll'),'--fixture-home',home]]
 ];
 const set=(s,key,field)=>[...new Set(s[key].map(x=>x[field]))].sort();
 const results=[];
 for(const [name,exe,prefix] of cmd){
  function run(sessionSalt,projectSalt){
   const args=[...prefix,'--watch','1','--fixture-day-start','1792454400000',...modules.flatMap(h=>['--module',h])];
   const env={...shared,AI_CLI_GRAPH_SESSION_SALT:sessionSalt,...(projectSalt?{AI_CLI_GRAPH_PROJECT_SALT:projectSalt}:{})};
   const r=spawnSync(exe,args,{cwd:root,env,encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024});
   assert.equal(r.status,0);assert.ok(!r.stdout.includes(tmp)&&!r.stdout.includes('/Users/dev/')&&!r.stdout.includes(prefs.projectSalt));
   const snap=JSON.parse(r.stdout.trim()),feed=new ModularSessionFeed(modules,{projectIdentityScope:projectSalt?'device_local':'service_run'});assert.ok(feed.apply(snap));return snap;
  }
  const a=run('1'.repeat(64),prefs.projectSalt),b=run('2'.repeat(64),prefs.projectSalt),c=run('3'.repeat(64),null),d=run('4'.repeat(64),null);
  const projects=set(a,'project_bindings','project_key');assert.ok(projects.length>=2);assert.deepEqual(projects,set(b,'project_bindings','project_key'));
  for(const [key,field] of [['observations','session_key'],['task_events','task_key'],['usage_observations','response_key']]){
   const second=new Set(set(b,key,field));assert.ok(set(a,key,field).every(x=>!second.has(x)),key+' unexpectedly stable');
  }
  const ephemeral=new Set(set(d,'project_bindings','project_key'));assert.ok(set(c,'project_bindings','project_key').every(x=>!ephemeral.has(x)));
  results.push({producer:name,stable_project_keys:projects.length,rotating_session_task_and_usage:true,default_ephemeral:true});
 }
 const provider=new PausableProvider(()=>new ModularLinuxLive({dlcs:['dsh'],sessionEnabled:true,fixtureHome:home,fixtureDayStart:1792454400000,projectSalt:prefs.projectSalt,cycleSeconds:10}),{projectPreferences:prefs});
 app=await startGraphServer(provider);const auth={'X-Graph-Token':app.token};
 async function waitSnapshot(test){for(let i=0;i<40;i++){const r=await fetch(app.origin+'/api/graph',{headers:auth});assert.equal(r.status,200);const s=await r.json();if(test(s))return s;await new Promise(r=>setTimeout(r,200));}throw Error('fixture snapshot timeout');}
 const first=await waitSnapshot(s=>s.task_observation?.connection_state==='current'&&s.task_observation?.project_bindings?.length>0);
 const project=first.task_observation.project_bindings[0].project_key;
 const alias=await fetch(app.origin+'/api/projects/alias',{method:'POST',headers:{...auth,Origin:app.origin,'Content-Type':'application/json'},body:JSON.stringify({project_key:project,alias:'测试工作区'})});assert.equal(alias.status,200);
 await fetch(app.origin+'/api/monitor/pause',{method:'POST',headers:{...auth,Origin:app.origin}});
 await fetch(app.origin+'/api/monitor/resume',{method:'POST',headers:{...auth,Origin:app.origin}});
 const resumed=await waitSnapshot(s=>s.monitor_control.generation===2&&s.task_observation?.connection_state==='current'&&s.task_observation?.project_bindings?.length>0);
 assert.deepEqual(resumed.project_preferences.aliases,[{project_key:project,alias:'测试工作区'}]);
 const old=new Set(first.session_feed.nodes.map(n=>n.id));assert.ok(resumed.session_feed.nodes.every(n=>!old.has(n.id)));
 assert.equal(new ProjectPreferences(path.join(tmp,'data')).view([project]).aliases[0].alias,'测试工作区');
 console.log(JSON.stringify({results,http_alias_saved:true,pause_resume_alias_retained:true,rotating_sessions:true,model_calls:0}));
}finally{await app?.stop();fs.rmSync(tmp,{recursive:true,force:true});}
