// No models: controlled real Node processes with exact installed-package entry paths.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {nativeProcessPlan} from '../modules/native-process-plan.mjs';
import {ModularLinuxLive} from '../collector/modular-linux.mjs';
import {startGraphServer} from '../graph/server.mjs';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cli-graph-modules-'));
const mk=(suffix,body)=>{const p=path.join(tmp,suffix);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,body);return p;};
const suffixes=['node_modules/@deepseek-ai/dsh/lib/bin.js','node_modules/@moonshot-ai/kimi-code/dist/main.mjs','node_modules/@minimax-ai/code/cli.js'];
const childFiles=suffixes.map(p=>mk(p,'setInterval(()=>{},1000);'));
const parent=mk('node_modules/@openai/codex/bin/codex.js',`const {spawn}=require('node:child_process');const children=process.argv.slice(2).map(p=>spawn(process.execPath,[p],{stdio:'ignore'}));console.log(JSON.stringify(children.map(p=>p.pid)));process.on('SIGTERM',()=>{for(const p of children)p.kill();process.exit(0)});setInterval(()=>{},1000);`);
const p=spawn(process.execPath,[parent,...childFiles],{stdio:['ignore','pipe','ignore']});
const childPids=await new Promise((res,rej)=>{let s='';p.stdout.on('data',b=>{s+=b;if(s.includes('\n'))res(JSON.parse(s.split('\n')[0]));});p.on('error',rej);p.on('exit',c=>rej(Error('fixture exited '+c)));});
const [dsh,kimi,mini]=childPids;
const exe=path.resolve('build/modular-linux-process-exporter');
const take=(dlcs,codexEnabled=true)=>JSON.parse(execFileSync(exe,nativeProcessPlan({dlcs,codexEnabled}).arguments,{encoding:'utf8',env:{PATH:'/usr/bin:/bin',LANG:'C'}}));
const target=(s,pid,h)=>s.rows.find(r=>r.role==='target'&&r.pid===pid&&r.harness===h);
let app;
try{
 await new Promise(r=>setTimeout(r,300));
 const core=take([]);assert.deepEqual(core.enabled_modules,['codex']);assert.ok(target(core,p.pid,'codex'));assert.equal(target(core,p.pid,'codex').runtime_role,'codex_launcher');const resource=target(core,p.pid,'codex').resource_sample;assert.ok(Number.isSafeInteger(resource.cpu_time_us)&&resource.cpu_time_us>=0);assert.ok(resource.resident_bytes>0);assert.ok(core.rows.filter(r=>r.role==='ancestor').every(r=>!Object.hasOwn(r,'resource_sample')));assert.ok(!core.rows.some(r=>[dsh,kimi,mini].includes(r.pid)&&r.role==='target'));
 const only=take(['dsh']);assert.deepEqual(only.enabled_modules,['codex','dsh']);assert.ok(target(only,dsh,'dsh'));assert.ok(!only.rows.some(r=>[kimi,mini].includes(r.pid)&&r.role==='target'));
 for(const [id,pid] of [['dsh',dsh],['kimi-code',kimi],['minimax-code',mini]]){const s=take([id],false);assert.deepEqual(s.enabled_modules,[id]);assert.ok(target(s,pid,id));assert.ok(!s.rows.some(r=>r.role==='target'&&r.harness==='codex'));}
 const dev=take(['dsh','kimi-code','minimax-code']);assert.ok(target(dev,dsh,'dsh'));assert.ok(target(dev,kimi,'kimi-code'));assert.ok(target(dev,mini,'minimax-code'));for(const id of childPids)assert.equal(dev.rows.find(r=>r.pid===id).parent_pid,p.pid);
 const live=new ModularLinuxLive({dlcs:['dsh','kimi-code','minimax-code'],cycleSeconds:5});app=await startGraphServer(live);await new Promise(r=>setTimeout(r,2300));const response=await fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}});assert.equal(response.status,200);const data=await response.json();assert.equal(data.distribution_mode,'modular_development');assert.equal(data.session_feed.health,'disabled');const nodes=data.process_streams.flatMap(s=>s.nodes);const edges=data.process_streams.flatMap(s=>s.edges);const node=nodes.find(n=>n.process.pid===p.pid);assert.ok(node);const measured=data.resource_summary.rows.find(r=>r.pid===node.process.pid&&r.start_time_us===node.process.start_time_us);assert.ok(measured&&Number.isFinite(measured.cpu_percent)&&measured.resident_bytes>0);assert.equal(data.resource_summary.cpu_scope,'one_logical_cpu');for(const pid of childPids){const to=nodes.find(n=>n.process.pid===pid);assert.ok(to);assert.ok(edges.some(e=>e.from===node.id&&e.to===to.id&&e.kind==='process_ancestry'&&e.confidence==='confirmed'));}
 await app.stop();app=null;
 const independent=new ModularLinuxLive({dlcs:['dsh'],codexEnabled:false,cycleSeconds:5});app=await startGraphServer(independent);await new Promise(r=>setTimeout(r,1500));const scoped=await fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}}).then(r=>r.json());assert.deepEqual(scoped.module_catalog.filter(m=>m.enabled).map(m=>m.id),['dsh']);assert.ok(scoped.process_streams.flatMap(x=>x.nodes).some(n=>n.harness==='dsh'&&n.process.pid===dsh));assert.ok(!scoped.process_streams.flatMap(x=>x.nodes).some(n=>n.harness==='codex'));
 assert.equal(data.semantic_delegation,'not_implemented');assert.equal((await fetch(app.origin+'/process-view.mjs')).status,200);
 console.log(JSON.stringify({nativeResourceSampling:true,coreOnly:true,dshOnly:true,nonCodexIndependent:true,developerAll:true,parentEdges:3,http:response.status,source:'real controlled Linux Node fixtures (not model tasks)',noSessionRead:true,diagnostics:data.diagnostics.process}));
}finally{if(app)await app.stop();p.kill('SIGTERM');}

