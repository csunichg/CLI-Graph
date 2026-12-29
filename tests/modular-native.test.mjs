import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {nativeProcessPlan} from '../modules/native-process-plan.mjs';
import {ModularSnapshotAdapter} from '../collector/modular-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {validEvent} from '../protocol/validate.mjs';
const mk=(h,pid,parent=null,role)=>({pid,start_time_us:pid*1000,parent_pid:parent,parent_start_time_us:parent?parent*1000:null,harness:h,role:'target',...(role?{runtime_role:role}:{})});
const shot=(rows,enabled_modules=['codex'],seq=1)=>({kind:'p0_process_snapshot',collector_instance_id:'modtest',sequence:seq,snapshot_id:'modtest-'+seq,observed_at_ms:Date.now(),source:'cli-graph-linux-modular',quality:'complete_os_listing',native_listing_complete:true,classification_degraded:false,scope:'module-scoped-v1',enabled_modules:[...enabled_modules].sort(),rows});
const make=(ids=['codex'])=>new ModularSnapshotAdapter({host_id:'fixture-h',boot_id:'fixture-b',enabledModules:ids,evidence_class:'synthetic'});
test('core loads only Codex rule files, not optional module content',()=>{const reads=[];const p=nativeProcessPlan({readFile:url=>{reads.push(url.pathname);return fs.readFileSync(url,'utf8');}});assert.deepEqual(p.enabled,['codex']);assert.equal(reads.length,2);assert.ok(reads.every(s=>s.includes('/builtin/codex/')));assert.ok(p.arguments.includes('codex_launcher'));});
test('developer selection reads exactly selected optional descriptors',()=>{let read=[];const p=nativeProcessPlan({dlcs:['dsh'],readFile:url=>{read.push(url.pathname);return fs.readFileSync(url,'utf8');}});assert.deepEqual(p.enabled,['codex','dsh']);assert.equal(read.length,3);assert.ok(read.some(s=>s.endsWith('/dlc/dsh/discovery-v1.json')));assert.ok(!read.some(s=>s.includes('kimi-code')||s.includes('minimax-code')));assert.throws(()=>nativeProcessPlan({dlcs:['dsh','dsh']}));assert.throws(()=>nativeProcessPlan({dlcs:['unknown']}));});
test('module set mismatch rejected before graph mutations',()=>{const a=make();assert.throws(()=>a.convert(shot([mk('codex',1)],['codex','dsh'])),/UNEXPECTED_MODULE_SCOPE/);assert.equal(a.sequence,0);});
test('disabled target cannot appear in canonical graph',()=>{const a=make(),g=new ReplayGraph();for(const e of a.convert(shot([mk('codex',1),mk('dsh',2,1)])))g.apply(e);const s=g.snapshot()[0];assert.equal(s.nodes.length,1);assert.equal(s.nodes[0].harness,'codex');assert.equal(s.health,'degraded');});
test('enabled DSH may form only an evidenced OS ancestry edge',()=>{const a=make(['codex','dsh']),g=new ReplayGraph();const rows=[mk('codex',1,null,'codex_launcher'),mk('dsh',2,1)];const es=a.convert(shot(rows,['codex','dsh']));for(const e of es)g.apply(e);const s=g.snapshot()[0];assert.equal(s.nodes.length,2);assert.equal(s.nodes.find(n=>n.harness==='codex').runtime_role,'codex_launcher');assert.equal(s.edges[0].kind,'process_ancestry');assert.equal(s.capabilities.semantic_delegation,'not_implemented');assert.equal(validEvent({...es.find(e=>e.kind==='process_observed'&&e.harness==='dsh'),scope:'three-target-harnesses'}),false);});

