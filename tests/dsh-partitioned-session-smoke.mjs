// Local independent DSH session process + legacy core session process. Uses
// isolated public samples only and actually stops one owned child to confirm
// the other collector and graph continue correctly.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {root} from '../collector/feed.mjs';
import {ModularLinuxLive} from '../collector/modular-linux.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';import {startGraphServer} from '../graph/local-http.mjs';
if(process.platform!=='linux')throw Error('LINUX_ONLY');
const tmp=fs.mkdtempSync(path.join(root,'build','partitioned-public-')),home=path.join(tmp,'home'),fix=path.join(root,'upstream','agent-speed','spec','fixtures');
fs.mkdirSync(home);for(const [src,dst] of [['codex','.codex'],['dsh','.dsh']])fs.cpSync(path.join(fix,src),path.join(home,dst),{recursive:true,errorOnExist:true});
let live;const provider=new PausableProvider(()=>live=new ModularLinuxLive({dlcs:['dsh'],sessionEnabled:true,fixtureHome:home,fixtureDayStart:1792454400000,independentDsh:true,cycleSeconds:20}));
let app;
try{
 app=await startGraphServer(provider);const headers={'X-Graph-Token':app.token};
 async function until(condition){for(let i=0;i<60;i++){const r=await fetch(app.origin+'/api/graph',{headers});assert.equal(r.status,200);const s=await r.json();if(condition(s))return s;await new Promise(r=>setTimeout(r,200));}throw Error('FIXTURE_TIMEOUT');}
 const initial=await until(s=>s.session_feed?.health==='ready'&&s.usage_summary?.records===17);
 assert.equal(initial.usage_summary.by_module.find(x=>x.key==='dsh').known_token_sum,23840);
 assert.equal(initial.task_observation.tasks.length,7);assert.equal(initial.task_observation.connection_state,'current');
 const corePid=live.sessionFeed.child.pid,dshPid=live.dshSessionFeed.child.pid;assert.notEqual(corePid,dshPid);
 // Actual test-owned process is terminated while its supervisor remains
 // running. Observe explicit partial health before automatic reconnection.
 const restartBefore=live.dshSessionFeed.restarts;live.dshSessionFeed.child.kill();
 const partial=await until(s=>s.session_feed?.health==='degraded'&&s.session_feed.partitions.some(x=>x.id==='dsh'&&x.health==='unavailable'));
 assert.ok(partial.session_feed.nodes.some(n=>n.harness==='codex'&&n.status==='observed'));
 assert.ok(partial.session_feed.nodes.filter(n=>n.harness==='dsh').every(n=>n.status==='stale'));
 assert.equal(partial.task_observation.connection_state,'partial');
 assert.equal(partial.usage_summary.by_module.some(x=>x.key==='dsh'),false);assert.ok(partial.usage_summary.by_module.some(x=>x.key==='codex'));
 const recovered=await until(s=>s.session_feed?.health==='ready'&&s.usage_summary?.records===17&&live.dshSessionFeed.restarts>restartBefore);
 assert.equal(live.sessionFeed.child.pid,corePid);assert.notEqual(live.dshSessionFeed.child.pid,dshPid);
 assert.equal(recovered.task_observation.tasks.length,7);
 const before=[live.sessionFeed.child.pid,live.dshSessionFeed.child.pid];
 await fetch(app.origin+'/api/monitor/pause',{method:'POST',headers:{...headers,Origin:app.origin}});
 const paused=await until(s=>s.monitor_control.paused);
 for(const pid of before){for(let i=0;i<20;i++){try{process.kill(pid,0);await new Promise(r=>setTimeout(r,50));}catch(e){assert.equal(e.code,'ESRCH');break;}}assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}
 assert.equal(paused.session_feed.nodes.every(n=>n.status==='stale'),true);
 await fetch(app.origin+'/api/monitor/resume',{method:'POST',headers:{...headers,Origin:app.origin}});
 await until(s=>s.monitor_control.generation===2&&s.session_feed.health==='ready');
 console.log(JSON.stringify({independent_processes:true,initial_usage_records:17,initial_tasks:7,actual_dsh_child_exit_isolated:true,other_native_collector_unchanged:true,partial_health_without_fake_activity:true,dsh_reconnected:true,both_children_stopped_by_pause:true,resumed_fresh_generation:true,model_calls:0}));
}finally{await app?.stop();fs.rmSync(tmp,{recursive:true,force:true});}
