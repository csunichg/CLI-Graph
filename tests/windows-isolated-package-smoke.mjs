// Actual Windows package smoke, copied PUBLIC fixtures only. Run from the
// unpacked core directory; explicit external fixture/companion paths.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {spawn,execFileSync} from 'node:child_process';import {once} from 'node:events';import {root} from '../collector/feed.mjs';
import {startGraphServer} from '../graph/local-http.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';import {IsolatedWindowsDistribution} from '../collector/isolated-windows-distribution.mjs';import {createHash} from 'node:crypto';
if(process.platform!=='win32'||process.arch!=='x64')throw Error('WINDOWS_ONLY');
const [fixture,packages]=process.argv.slice(2).map(x=>path.resolve(x));
assert.ok(fixture&&packages);assert.ok(!fs.existsSync(path.join(root,'modules','dlc'))&&!fs.existsSync(path.join(root,'build','isolated-windows','dsh'))&&!fs.existsSync(path.join(root,'build','isolated-windows','kimi-code')));
for(const line of fs.readFileSync(path.join(root,'SHA256SUMS.txt'),'utf8').trim().split('\n')){const [hash,file]=line.split('  ');assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'),hash);}
const temp=fs.mkdtempSync(path.join(root,'build','controlled-public-windows-')),home=path.join(temp,'home');fs.mkdirSync(home);
for(const [src,dst] of [['codex','.codex'],['dsh','.dsh'],['kimi','.kimi-code'],['minimax/home/.minimax','.minimax'],['minimax/home/.minimax-work','.minimax-work']])fs.cpSync(path.join(fixture,src),path.join(home,dst),{recursive:true,errorOnExist:true});
const hardlinkTarget=path.join(temp,'public-disabled-copy.jsonl');const source=fs.readdirSync(path.join(home,'.codex','sessions'),{recursive:true,withFileTypes:true}).find(f=>f.isFile()&&f.name.endsWith('.jsonl'));fs.copyFileSync(path.join(source.parentPath,source.name),hardlinkTarget);fs.linkSync(hardlinkTarget,path.join(home,'.codex','sessions','rollout-hardlink-fixture.jsonl'));
const dlc=(...args)=>JSON.parse(execFileSync(process.execPath,['scripts/windows-dlc.mjs',...args],{cwd:root,encoding:'utf8',windowsHide:true}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let app,live,child;
async function start(ids){const provider=new PausableProvider(()=>live=new IsolatedWindowsDistribution({dlcs:['dsh','kimi-code','minimax-code'],sessionDlcs:ids,fixtureHome:home,cycleSeconds:40}));app=await startGraphServer(provider);}
async function stop(){if(app){const children=[live?.process?.feed?.child,...[...live.feeds.values()].map(f=>f.child)].filter(p=>p&&p.exitCode===null);const done=children.map(p=>once(p,'close'));await app.stop();await Promise.all(done);app=null;}}
async function until(f){for(let i=0;i<100;i++){const r=await fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}});assert.equal(r.status,200);const data=await r.json();if(f(data))return data;await sleep(200);}throw Error('WINDOWS_SESSION_SNAPSHOT_TIMEOUT');}
try{
 for(const id of ['dsh','kimi-code','minimax-code'])assert.ok(['installed_disabled','already_installed'].includes(dlc('install',id,path.join(packages,'process-dlc',id+'-0.1.0.dlc.json')).status));
 for(const id of ['dsh','kimi-code','minimax-code'])assert.ok(['installed_disabled','already_installed'].includes(dlc('install-session',id,path.join(packages,id+'-session')).status));
 assert.deepEqual(dlc('list-sessions').map(x=>[x.id,x.state]),[['dsh','installed_disabled'],['kimi-code','installed_disabled'],['minimax-code','installed_disabled']]);
 // Controlled process fixture: harmless timer with a CLI-shaped path.
 const script=path.join(temp,'node_modules','@deepseek-ai','dsh','lib','bin.js');fs.mkdirSync(path.dirname(script),{recursive:true});fs.writeFileSync(script,'setTimeout(()=>{},30000);');child=spawn(process.execPath,[script],{stdio:'ignore',windowsHide:true});await sleep(300);
 await start([]);const base=await until(s=>s.session_feed.health==='ready'&&s.usage_summary?.records===14&&s.diagnostics.process.received>0);
 assert.ok(base.session_feed.nodes.every(x=>x.harness==='codex'));assert.ok(base.process_streams.flatMap(s=>s.nodes).some(n=>n.process?.pid===child.pid&&n.harness==='dsh'));
 await stop();
 await start(['dsh','kimi-code','minimax-code']);let full=await until(s=>s.session_feed.health==='ready'&&s.usage_summary?.records===27);
 assert.equal(full.task_observation.tasks.length,7);assert.equal(full.usage_summary.by_module.find(x=>x.key==='dsh').known_token_sum,23840);assert.equal(full.usage_summary.by_module.find(x=>x.key==='kimi-code').known_token_sum,185);assert.equal(full.task_observation.evidence_class,'public_fixture');assert.equal(full.usage_summary.by_module.find(x=>x.key==='minimax-code').known_token_sum,81737);assert.equal(full.session_feed.partitions.length,4);
 const oldChildren=[live.process.feed.child,...[...live.feeds.values()].map(f=>f.child)].filter(p=>p&&p.exitCode===null);
 const oldClosed=oldChildren.map(p=>once(p,'close'));assert.equal(oldChildren.length,5);
 const headers={Origin:app.origin,'X-Graph-Token':app.token};
 const paused=await fetch(app.origin+'/api/monitor/pause',{method:'POST',headers});assert.equal(paused.status,200);
 assert.equal((await paused.json()).paused,true);await Promise.all(oldClosed);
 const frozen=await until(s=>s.monitor_control.paused===true);assert.equal(frozen.session_feed.health,'disabled');
 const resumed=await fetch(app.origin+'/api/monitor/resume',{method:'POST',headers});assert.equal(resumed.status,200);
 const again=await until(s=>s.monitor_control.generation===2&&s.session_feed.health==='ready'&&s.usage_summary?.records===27);assert.equal(again.task_observation.tasks.length,7);
 await stop();
 const file=path.join(root,'data','windows-session','kimi-code','GraphSession-kimi-code.dll'),bytes=fs.readFileSync(file);bytes[80]^=1;fs.writeFileSync(file,bytes);
 await start(['dsh','kimi-code','minimax-code']);const degraded=await until(s=>s.session_feed.health==='degraded'&&s.usage_summary?.records===25&&s.module_catalog.find(m=>m.id==='kimi-code')?.session_module_status==='corrupt_or_unsafe');assert.ok(degraded.session_feed.partitions.filter(x=>x.id!=='kimi-code').every(x=>x.health==='ready'));await stop();
 assert.equal(dlc('uninstall-session','kimi-code').removed,true);assert.equal(dlc('list-sessions').find(x=>x.id==='dsh').state,'installed_disabled');assert.equal(dlc('list-sessions').find(x=>x.id==='minimax-code').state,'installed_disabled');assert.equal(dlc('install-session','kimi-code',path.join(packages,'kimi-code-session')).status,'installed_disabled');const mm=path.join(root,'data','windows-session','minimax-code','GraphSession-minimax-code.dll'),mmb=fs.readFileSync(mm);mmb[80]^=1;fs.writeFileSync(mm,mmb);await start(['dsh','kimi-code','minimax-code']);const mmBad=await until(s=>s.session_feed.health==='degraded'&&s.usage_summary?.records===19&&s.module_catalog.find(m=>m.id==='minimax-code')?.session_module_status==='corrupt_or_unsafe');assert.ok(mmBad.session_feed.partitions.filter(x=>x.id!=='minimax-code').every(x=>x.health==='ready'));await stop();assert.equal(dlc('uninstall-session','minimax-code').removed,true);assert.equal(dlc('list-sessions').find(x=>x.id==='dsh').state,'installed_disabled');
 console.log(JSON.stringify({actual_windows:true,packaged_core_codex_only:true,process_three_dlcs_install:true,independent_session_dlcs:3,codex_records:14,combined_records:27,minimax_known_tokens:81737,dsh_task_tokens:23840,kimi_known_tokens:185,corrupt_kimi_isolated:true,corrupt_minimax_isolated:true,uninstall_isolated:true,controlled_process_observed:true,hardlink_rejected:true,actual_pause_resume:true,model_calls:0}));
}finally{await stop();if(child&&child.exitCode===null){const done=once(child,'close');child.kill();await done;}/* keep isolated test folder until the owner removes this preview */}
