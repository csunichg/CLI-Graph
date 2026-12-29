import test from 'node:test';import assert from 'node:assert/strict';import {PartitionedSessionFeed} from '../collector/partitioned-session-feed.mjs';
const key=n=>n.toString(16).padStart(64,'0');
const parts=[{id:'base',modules:['codex']},{id:'dsh',modules:['dsh']}];
const make=()=>new PartitionedSessionFeed(['codex','dsh'],parts);
function snap(h,seq=1,instance=h){
 const id=h==='codex'?1:2,session=key(id),task=key(id+10),response=key(id+20);
 return {kind:'p1_session_snapshot',collector_instance_id:instance,sequence:seq,observed_at_ms:1000+seq,state:'running',scope:'module-scoped-v1',enabled_modules:[h],observations:[{harness:h,session_key:session,phase:'idle'}],usage_truncated:false,usage_observations:[{harness:h,response_key:response,session_key:session,model_key:null,end_ms:900,input:12,output:8,cache_read:2,cache_write:null,reasoning:null}],project_identity_scope:'service_run',task_capable_modules:[h],task_truncated:false,task_events:[{harness:h,session_key:session,task_key:task,event_key:key(id+30),kind:'started',occurred_at_ms:800,source_order:1}],usage_task_bindings:h==='dsh'?[{harness:h,response_key:response,session_key:session,task_key:task,evidence:'explicit_response_turn'}]:[],project_bindings:[{harness:h,session_key:session,project_key:key(90),evidence:'explicit_session_workspace'}],session_links:[]};
}
test('partition validation forbids overlapping, missing or substituted modules',()=>{assert.throws(()=>new PartitionedSessionFeed(['codex','dsh'],[{id:'a',modules:['codex']},{id:'b',modules:['codex','dsh']}]));
 const p=make();assert.throws(()=>p.apply('base',snap('dsh')),/INVALID_SESSION_SNAPSHOT/);assert.equal(p.snapshot().nodes.length,0);
});
test('one producer failure marks its own sessions stale, other remains visible and totals lower-bound',()=>{
 const p=make();p.apply('base',snap('codex'));assert.equal(p.health,'degraded');p.apply('dsh',snap('dsh'));assert.equal(p.health,'ready');
 assert.equal(p.usageSummary.known_token_sum,40);assert.equal(p.usageSummary.by_task[0].known_token_sum,20);assert.equal(p.usageSummary.by_current_workspace[0].known_token_sum,40);
 p.disconnect('dsh');assert.equal(p.health,'degraded');assert.equal(p.taskObservation.connection_state,'partial');assert.equal(p.usageSummary.known_token_sum,20);assert.ok(p.snapshot().nodes.find(n=>n.harness==='dsh').status==='stale');assert.ok(p.snapshot().nodes.find(n=>n.harness==='codex').status==='observed');
 p.apply('dsh',snap('dsh',1,'dsh-new'));assert.equal(p.health,'ready');assert.equal(p.usageSummary.known_token_sum,40);assert.equal(p.taskObservation.tasks.length,2);
 p.disconnect('base');p.disconnect('dsh');assert.equal(p.taskObservation.connection_state,'stale');assert.equal(p.usageSummary.state,'stale');assert.equal(p.snapshot().nodes.every(n=>n.status==='stale'),true);
});
