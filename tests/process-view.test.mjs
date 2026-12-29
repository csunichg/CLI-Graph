import test from 'node:test';
import assert from 'node:assert/strict';
import {P0SnapshotAdapter} from '../collector/p0-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {validEvent} from '../protocol/validate.mjs';
import {processView,edgePath} from '../ui/process-view.mjs';
const row=(pid,role,parent=null,harness='codex')=>({pid,start_time_us:pid*100,parent_pid:parent,parent_start_time_us:parent?parent*100:null,role:'target',harness,...(role?{runtime_role:role}:{})});
const rows=[row(1,'codex_app_server'),row(2,'codex_launcher'),row(3,'codex_native',2),row(4,'codex_desktop')];
function graph(rows){const a=new P0SnapshotAdapter({host_id:'h',boot_id:'b',evidence_class:'synthetic'}),g=new ReplayGraph();
const es=a.convert({kind:'p0_process_snapshot',collector_instance_id:'fixture',sequence:1,snapshot_id:'fixture-1',observed_at_ms:1000,source:'agentspeed-windows-p0',quality:'complete_os_listing',native_listing_complete:true,classification_degraded:false,scope:'three-target-harnesses',rows});for(const e of es)g.apply(e);return {state:g.snapshot()[0],es};}
test('four raw Codex processes present as two runtime candidates and one backend',()=>{const {state}=graph(rows);const pv=processView(state.nodes,state.edges);assert.equal(pv.rawCount,4);assert.equal(pv.runtimeCount,2);assert.equal(pv.services,1);assert.equal(pv.folded.size,1);assert.equal(pv.nodes.length,3);assert.equal(pv.byRuntime.values().next().value.launcher.process.pid,2);assert.equal(pv.byRuntime.values().next().value.edge.evidence_refs.length,2);assert.equal(state.nodes.length,4);assert.equal(state.edges.length,1);assert.equal(processView(state.nodes,state.edges,{raw:true}).nodes.length,4);});
test('native Codex processes and legitimate exec children never collapse by vendor alone',()=>{const {state}=graph([row(1,'codex_native'),row(2,'codex_exec',1)]);assert.equal(processView(state.nodes,state.edges).nodes.length,2);});
test('wrapper with multiple children or incoming edge is not hidden',()=>{for(const rs of [[...rows,row(5,'codex_exec',2)],[row(1,'codex_native'),row(2,'codex_launcher',1),row(3,'codex_native',2)]]){const {state}=graph(rs);assert.equal(processView(state.nodes,state.edges).folded.size,0);}});
test('stale edges never establish a fold',()=>{const {state}=graph(rows);state.edges[0].status='stale';assert.equal(processView(state.nodes,state.edges).folded.size,0);});
test('legacy replay without role preserves all nodes',()=>{const {state}=graph([row(1,null),row(2,null,1)]);assert.equal(processView(state.nodes,state.edges).nodes.length,2);});
test('allowlist rejects raw arguments and non-Codex roles; invalid metadata does not hide process',()=>{const {state,es}=graph([row(1,'secret-raw-prompt'),row(2,'codex_launcher',null,'kimi-code')]);assert.equal(state.nodes.length,2);assert.equal(state.health,'degraded');const {es:valid}=graph(rows);const e=valid.find(e=>e.kind==='process_observed');assert.equal(validEvent({...e,runtime_role:'anything else'}),false);assert.equal(validEvent({...e,harness:'kimi-code'}),false);});

test('nonadjacent links bypass intermediate lane nodes via row gap',()=>{const a={x:60,y:56},b={x:710,y:56};assert.match(edgePath(a,b,225,76),/L 665 43/);assert.match(edgePath(b,a,225,76),/L 330 43/);assert.doesNotMatch(edgePath(a,{x:385,y:56},225,76),/ L /);});
