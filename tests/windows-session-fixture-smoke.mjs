// Cross-platform smoke of the Windows C# session reader using publicly checked
// in upstream fixtures ONLY. No real session directory or model call.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import assert from 'node:assert/strict';
import {root} from '../collector/feed.mjs';import {ModularSessionFeed} from '../collector/modular-session-feed.mjs';
const build=path.join(root,'build'),fix=path.join(root,'upstream','agent-speed','spec','fixtures');
const hosts=process.platform==='win32'?[path.join(root,'tools','dotnet10','dotnet.exe'),'dotnet.exe']:[path.join(build,'dotnet-sdk','dotnet'),'dotnet'];
const exe=fs.existsSync(hosts[0])?hosts[0]:hosts[1],dll=path.join(build,'modular-windows-session','ModularWindowsSessionProbe.dll');
assert.ok(fs.existsSync(dll),'Build C# session probe first');
const tmp=fs.mkdtempSync(path.join(build,'windows-session-public-'));
try{
 const home=path.join(tmp,'home');fs.mkdirSync(home);
 for(const [src,dst] of [['codex','.codex'],['dsh','.dsh'],['kimi','.kimi-code'],['minimax/home/.minimax','.minimax'],['minimax/home/.minimax-work','.minimax-work']])fs.cpSync(path.join(fix,src),path.join(home,dst),{recursive:true,errorOnExist:true});
 const reports=[];
 const allow=new Set(['PATH','SYSTEMROOT','WINDIR','COMSPEC','TEMP','TMP','DOTNET_ROOT','PROGRAMFILES','PROGRAMFILES(X86)']);
 const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>allow.has(k.toUpperCase()))),HOME:home,USERPROFILE:home,DOTNET_CLI_HOME:home,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',TZ:'UTC',AI_CLI_GRAPH_SESSION_SALT:'a'.repeat(64)};
 for(const modules of [['codex'],['codex','dsh'],['codex','dsh','kimi-code','minimax-code']]){
  const run=spawnSync(exe,[dll,'--watch','2','--fixture-home',home,'--fixture-day-start','1792454400000',...modules.flatMap(m=>['--module',m])],{cwd:root,env,encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024,windowsHide:true});
  assert.equal(run.status,0,'C# fixture collector did not complete');
  assert.ok(!run.stdout.includes('windows-session-public-')&&!run.stdout.includes('session-dsh-main')&&!run.stdout.includes('/Users/dev/'));
  const snaps=run.stdout.trim().split(/\r?\n/).map(JSON.parse),feed=new ModularSessionFeed(modules);
  assert.equal(snaps.length,2);for(const s of snaps)assert.ok(feed.apply(s));
  const last=snaps.at(-1);assert.equal(feed.health,'ready');assert.deepEqual([...new Set(last.observations.map(o=>o.harness))].sort(),[...modules].sort());
  assert.equal(last.task_events.length,modules.includes('dsh')?15:9);
  if(modules.includes('dsh'))assert.equal(feed.usageSummary.by_module.find(x=>x.key==='dsh').known_token_sum,23840);
  assert.equal(feed.taskObservation.task_dispatch,'not_verified');
  reports.push({modules,usage_records:feed.usageSummary.records,lifecycle_events:last.task_events.length,tasks:feed.taskObservation.tasks.length,explicit_task_usage_records:last.usage_task_bindings.length,explicit_task_tokens:feed.usageSummary.by_task.reduce((sum,g)=>sum+(g.known_token_sum||0),0),parent_session_links:feed.taskObservation.session_links.length});
 }
 console.log(JSON.stringify({os:process.platform,evidence:'public_fixture_only',reports,model_calls:0}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
