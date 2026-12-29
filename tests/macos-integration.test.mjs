import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {macWorkbench} from '../collector/macos/workbench.mjs';
import {ModularSnapshotAdapter} from '../collector/modular-adapter.mjs';
import {MacProcessLive} from '../collector/modular-macos.mjs';
import {startGraphServer} from '../graph/local-http.mjs';

test('Mac welcome is paused, supports empty scope, and never observes when disabled',async t=>{
 const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'graph-mac-guide-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {provider,consumerSetup,consumerMonitorMode}=macWorkbench({directory:dir,home:dir});
 const app=await startGraphServer(provider,{consumerSetup,consumerMonitorMode});t.after(()=>app.stop());
 const headers={'X-Graph-Token':app.token,Origin:app.origin};
 const get=async()=>{const r=await fetch(app.origin+'/api/graph',{headers});assert.equal(r.status,200);return r.json();};
 assert.equal((await fetch(app.origin+'/api/graph')).status,401);
 const before=await get();assert.equal(before.consumer.started,false);assert.equal(before.monitor_control.generation,0);
 assert.equal(before.consumer.installation_mode,'official_help_only');assert.equal(before.monitor_control.paused,true);
 await assert.rejects(()=>consumerSetup.prepare('codex'),/SETUP_BUSY/);
 assert.throws(()=>consumerMonitorMode.switch({mode:'detailed',session_modules:['codex'],consent:'local_session_metadata_v1'}),/MONITOR_NOT_READY/);
 assert.equal((await fetch(app.origin+'/api/consumer/guide/none',{headers,method:'POST'})).status,200);
 const after=await get();assert.equal(after.consumer.started,true);assert.equal(after.monitor_control.paused,true);assert.ok(after.monitor_mode.choices.every(c=>!c.process_enabled));
 await assert.rejects(()=>consumerSetup.prepare('codex'),/NPM11_RUNTIME_REQUIRED/);
 assert.throws(()=>consumerMonitorMode.switch({mode:'detailed',session_modules:['codex'],consent:'local_session_metadata_v1'}),/UNAVAILABLE/);
 const empty=new MacProcessLive({codexEnabled:false});empty.start();assert.deepEqual(empty.snapshot().process_streams,[]);assert.equal(empty.snapshot().session_feed.health,'disabled');empty.stop();
});

test('macOS source maps exact process evidence and never fabricates a task',()=>{
 const a=new ModularSnapshotAdapter({host_id:'mac-fixture',boot_id:'mac-boot',source:'cli-graph-macos-modular'});
 const b={kind:'p0_process_snapshot',source:'cli-graph-macos-modular',scope:'module-scoped-v1',enabled_modules:['codex'],collector_instance_id:'mac-1',snapshot_id:'mac-1-1',sequence:1,observed_at_ms:Date.now(),quality:'complete_os_listing',native_listing_complete:true,classification_degraded:true,rows:[{pid:7,start_time_us:100,parent_pid:null,parent_start_time_us:null,role:'target',harness:'codex'}],exit_evidence:[]};
 const events=a.convert(b);assert.equal(events[0].quality,'degraded');const e=events.find(e=>e.kind==='process_observed');assert.equal(e.source,'cli-graph-macos-modular');assert.equal(e.phase,'unknown');assert.equal(e.runtime_role,undefined);assert.equal(e.process.pid,7);
 assert.throws(()=>new ModularSnapshotAdapter({host_id:'a',boot_id:'b',source:'fake-source'}),/UNSUPPORTED_PROBE_SOURCE/);
});
