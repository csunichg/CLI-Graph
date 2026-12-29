// Actual Windows native processes + isolated public C# session fixtures.
// The copied plain Codex fixture cwd is converted to a synthetic Windows path
// solely to test explicit project metadata on its native filesystem platform.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
import {root} from '../collector/feed.mjs';import {ModularWindowsLive} from '../collector/modular-windows.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';import {ProjectPreferences} from '../telemetry/project-preferences.mjs';import {startGraphServer} from '../graph/local-http.mjs';
if(process.platform!=='win32')throw Error('WINDOWS_ONLY');
const temp=fs.mkdtempSync(path.join(root,'build','windows-public-http-')),home=path.join(temp,'home'),fixture=path.join(root,'upstream','agent-speed','spec','fixtures'),profile=path.join(temp,'edge-profile');fs.mkdirSync(home);
for(const [src,dst] of [['codex','.codex'],['dsh','.dsh'],['kimi','.kimi-code'],['minimax/home/.minimax','.minimax'],['minimax/home/.minimax-work','.minimax-work']])fs.cpSync(path.join(fixture,src),path.join(home,dst),{recursive:true,errorOnExist:true});
function convert(o){if(!o||typeof o!=='object')return;for(const [k,v] of Object.entries(o)){if(k==='cwd'&&typeof v==='string'&&v.startsWith('/'))o[k]='C:\\PublicFixture\\workspace-'+v.split('/').at(-1);else convert(v);}}
for(const f of fs.readdirSync(path.join(home,'.codex','sessions'),{recursive:true,withFileTypes:true}))if(f.isFile()&&f.name.endsWith('.jsonl')){
 const full=path.join(f.parentPath,f.name),data=fs.readFileSync(full,'utf8').split(/\r?\n/).filter(Boolean).map(l=>{try{const x=JSON.parse(l);convert(x);return JSON.stringify(x);}catch{return l;}}).join('\n')+'\n';fs.writeFileSync(full,data);
}
const prefs=new ProjectPreferences(path.join(temp,'data'));let live,app,edge,ws;
const provider=new PausableProvider(()=>live=new ModularWindowsLive({dlcs:['dsh','kimi-code','minimax-code'],sessionEnabled:true,fixtureHome:home,fixtureDayStart:1792454400000,projectSalt:prefs.projectSalt,cycleSeconds:45}),{projectPreferences:prefs});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 app=await startGraphServer(provider);const auth={'X-Graph-Token':app.token};
 async function until(f){for(let i=0;i<80;i++){const r=await fetch(app.origin+'/api/graph',{headers:auth});assert.equal(r.status,200);const d=await r.json();if(f(d))return d;await sleep(200);}throw Error('WINDOWS_FIXTURE_SNAPSHOT_TIMEOUT');}
 const first=await until(s=>s.diagnostics.process.received>0&&s.session_feed.health==='ready'&&s.usage_summary?.records===32);
 assert.equal(first.task_observation.tasks.length,7);assert.equal(first.task_observation.evidence_class,'public_fixture');assert.equal(first.usage_summary.by_module.find(x=>x.key==='dsh').known_token_sum,23840);
 assert.ok(first.task_observation.project_bindings.length>0);const project=first.task_observation.project_bindings[0].project_key;
 const executable=path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft','Edge','Application','msedge.exe');
 edge=spawn(executable,['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
 const portfile=path.join(profile,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(portfile);i++)await sleep(100);
 const port=Number(fs.readFileSync(portfile,'utf8').split(/\r?\n/)[0]);assert.ok(port>0&&port<65536);
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
 let seq=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
 const cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evalJS=async expression=>(await cmd('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 const wait=async expr=>{for(let i=0;i<80;i++){if(await evalJS(expr))return;await sleep(100);}throw Error('DOM condition not met: '+expr);};
 await cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await cmd('Page.navigate',{url:app.url});
 await wait("document.querySelectorAll('.task-card').length===7");
 await evalJS("document.querySelector('#usageDetails').open=true;document.querySelector('#usageGroup').value='task';document.querySelector('#usageGroup').dispatchEvent(new Event('change'))");
 await wait("document.querySelectorAll('.usage-detail-card').length>=2");
 assert.ok(await evalJS("document.querySelector('#taskList').textContent.includes('Token')"));
 await evalJS("document.querySelector('#projectFilter').value="+JSON.stringify(project)+";document.querySelector('#projectFilter').dispatchEvent(new Event('change'))");
 await wait("document.querySelector('#projectAliasEditor').hidden===false");
 await evalJS("document.querySelector('#projectAliasInput').value='Windows验收项目';document.querySelector('#projectAliasSave').click()");
 await wait("document.querySelector('#projectFilter').selectedOptions[0].textContent.includes('Windows验收项目')");
 await evalJS("document.querySelector('#freezeTimeline').click()");
 await wait("document.querySelector('#timelineControls').hidden===false");
 assert.ok(await evalJS("document.querySelector('#projectAliasPanel').hidden"));
 await evalJS("document.querySelector('#resumeTimeline').click()");
 const processChild=live.feed.child,sessionChild=live.sessionFeed.child,done=[once(processChild,'close'),once(sessionChild,'close')];
 const pause=await fetch(app.origin+'/api/monitor/pause',{method:'POST',headers:{...auth,Origin:app.origin}});assert.equal(pause.status,200);await Promise.all(done);
 const paused=await until(s=>s.monitor_control.paused);assert.ok(paused.session_feed.nodes.every(n=>n.status==='stale'));
 const resume=await fetch(app.origin+'/api/monitor/resume',{method:'POST',headers:{...auth,Origin:app.origin}});assert.equal(resume.status,200);
 const again=await until(s=>s.monitor_control.generation===2&&s.session_feed.health==='ready'&&s.usage_summary.records===32);
 assert.deepEqual(again.project_preferences.aliases,[{project_key:project,alias:'Windows验收项目'}]);
 await wait("document.querySelectorAll('.task-card').length>0");
 assert.equal(again.task_observation.evidence_class,'public_fixture');
 console.log(JSON.stringify({actual_windows_process:true,public_session_records:32,tasks:7,task_tokens:23840,edge_token_detail:true,local_workspace_alias:true,history_freeze:true,both_children_stopped:true,resume_alias_retained:true,model_calls:0}));
}finally{
 ws?.close();if(edge&&edge.exitCode===null){const done=once(edge,'close');edge.kill();await done.catch(()=>{});}await app?.stop();
 // Only the explicitly created public fixture temp tree, on the test workspace.
 await sleep(350);try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:4,retryDelay:150});}catch{}
}