import test from 'node:test';import assert from 'node:assert/strict';
import {summarizeUsageSnapshot} from '../telemetry/usage-snapshot.mjs';
import {ModularSessionFeed} from '../collector/modular-session-feed.mjs';
const key=n=>n.toString(16).padStart(64,'0');
const row=(n,h='dsh')=>({harness:h,response_key:key(n),session_key:key(20),model_key:key(30),end_ms:1000+n,input:100,output:50,cache_read:30,cache_write:null,reasoning:null});
const snap=(seq,rows,enabled_modules=['codex','dsh'])=>({kind:'p1_session_snapshot',collector_instance_id:'source-a',sequence:seq,observed_at_ms:2000+seq,state:'running',scope:'module-scoped-v1',enabled_modules,observations:[],usage_truncated:false,usage_observations:rows});
test('snapshot lower-bound counts do not add cache/reasoning twice',()=>{const r=summarizeUsageSnapshot([row(1),row(2)],['dsh'],false);assert.equal(r.known_token_sum,300);assert.equal(r.counts.cache_read,60);assert.equal(r.counts.cache_write,null);assert.equal(r.completeness,'partial');assert.equal(r.by_module[0].known_token_sum,300);});
test('snapshot duplicate records idempotent, conflicting/disabled/raw-field observations fail closed',()=>{const e=row(1);assert.equal(summarizeUsageSnapshot([e,e],['dsh'],false).records,1);assert.throws(()=>summarizeUsageSnapshot([e,{...e,input:900}],['dsh'],false));assert.throws(()=>summarizeUsageSnapshot([e],['codex'],false));assert.throws(()=>summarizeUsageSnapshot([{...e,prompt:'secret'}],['dsh'],false));assert.throws(()=>summarizeUsageSnapshot([{...e,input:0}],['dsh'],false));});
test('empty and unknown usage are not zero',()=>{const u=summarizeUsageSnapshot([],['codex'],false);assert.equal(u.known_token_sum,null);assert.equal(u.state,'unknown');});
test('repeated collector snapshots replace not accumulate, and mark connection interruption',()=>{const f=new ModularSessionFeed(['codex','dsh']);f.apply(snap(1,[row(1)]));f.apply(snap(2,[row(1)]));assert.equal(f.usageSummary.known_token_sum,150);f.apply(snap(3,[row(1),row(2)]));assert.equal(f.usageSummary.known_token_sum,300);f.disconnect();assert.equal(f.usageSummary.state,'stale');assert.equal(f.usageSummary.known_token_sum,300);});
test('session scope verifies configured modules before accepting numeric stats',()=>{const f=new ModularSessionFeed(['codex']);assert.throws(()=>f.apply(snap(1,[row(1)],['codex','dsh'])));assert.throws(()=>f.apply(snap(1,[row(1)],['codex'])));assert.equal(f.usageSummary.state,'unknown');});
test('explicit DSH response turn attributes only verified response and task; unknown stays separate',()=>{
 const r1=row(1),r2=row(2),t={harness:'dsh',session_key:r1.session_key,task_key:key(40)},b={harness:'dsh',response_key:r1.response_key,session_key:r1.session_key,task_key:t.task_key,evidence:'explicit_response_turn'};
 const summary=summarizeUsageSnapshot([r1,r2],['dsh'],false,{tasks:[t],taskBindings:[b,b]});
 assert.equal(summary.known_token_sum,300);assert.equal(summary.by_task[0].known_token_sum,150);assert.equal(summary.unattributed_task.known_token_sum,150);assert.equal(summary.task_attribution,'explicit_partial');
 assert.throws(()=>summarizeUsageSnapshot([r1],['dsh'],false,{tasks:[],taskBindings:[b]}));assert.throws(()=>summarizeUsageSnapshot([r1],['dsh'],false,{tasks:[t],taskBindings:[{...b,session_key:key(999)}]}));
 const t2={...t,task_key:key(41)};assert.throws(()=>summarizeUsageSnapshot([r1],['dsh'],false,{tasks:[t,t2],taskBindings:[b,{...b,task_key:t2.task_key}]}));
});
test('current workspace grouping does not assert historical project attribution or double count shared sessions',()=>{
 const r1=row(1),r2={...row(2),session_key:key(21)},b={harness:'dsh',session_key:r1.session_key,project_key:key(50),evidence:'explicit_session_workspace'};
 const a=summarizeUsageSnapshot([r1,r2],['dsh'],false,{projectBindings:[b]});
 assert.equal(a.by_current_workspace[0].known_token_sum,150);assert.equal(a.unattributed_current_workspace.known_token_sum,150);assert.equal(a.project_attribution,'unknown');assert.equal(a.current_workspace_scope,'current_session_workspace_only');
 const ambiguous=summarizeUsageSnapshot([r1,r2],['dsh'],false,{projectBindings:[b,{...b,project_key:key(51)}]});
 assert.equal(ambiguous.by_current_workspace.length,0);assert.equal(ambiguous.unattributed_current_workspace.known_token_sum,300);
});
test('time windows use explicit observation reference, overlap without double counting and exclude future timestamps',()=>{
 const now=1000000000,rows=[{...row(1),end_ms:now},{...row(2),end_ms:now-3600001},{...row(3),end_ms:now-86400001},{...row(4),end_ms:now+1},{...row(5),end_ms:now-604800001}];
 const s=summarizeUsageSnapshot(rows,['dsh'],false,{observedAtMs:now});
 assert.equal(s.known_token_sum,750);assert.equal(s.window_reference_ms,now);assert.equal(s.future_timestamp_records,1);
 assert.deepEqual(s.by_time_window.map(x=>[x.key,x.records,x.known_token_sum]),[['hour',1,150],['day',2,300],['week',3,450]]);
 assert.equal(s.by_time_window[0].counts.cache_read,30);
 assert.equal(summarizeUsageSnapshot([rows[4]],['dsh'],false,{observedAtMs:now}).by_time_window[0].known_token_sum,null);
});

import {usageCoverage} from '../ui/usage-coverage.mjs';
test('coverage distinguishes positive reported counts and unknown per deduplicated response and every grouping',()=>{
 const r1={...row(1),input:100,output:50},r2={...row(2),input:200,output:null,cache_read:null},r3={...row(3),input:null,output:null,cache_read:null};
 const s=summarizeUsageSnapshot([r1,r1,r2,r3],['dsh'],false,{observedAtMs:2000});
 assert.equal(s.records,3);assert.equal(s.known_token_sum,350);assert.equal(s.completeness,'partial');assert.deepEqual(s.coverage.input_output,{both_reported:1,one_reported:1,neither_reported:1});
 assert.deepEqual(s.coverage.fields.input,{reported:2,unreported:1});assert.deepEqual(s.coverage.fields.output,{reported:1,unreported:2});assert.deepEqual(s.coverage.fields.cache_write,{reported:0,unreported:3});assert.equal(s.counts.cache_write,null);
 for(const g of [s.by_module[0],s.by_session[0],s.by_model[0],s.by_time_window[0],s.unattributed_task,s.unattributed_current_workspace])assert.deepEqual(usageCoverage(g),usageCoverage(s));
 const missing=summarizeUsageSnapshot([r3],['dsh'],true);assert.equal(missing.known_token_sum,null);assert.equal(usageCoverage(missing).neither,1);assert.equal(missing.truncated,true);
 const empty=summarizeUsageSnapshot([],['dsh'],false);assert.equal(empty.known_token_sum,null);assert.deepEqual(usageCoverage(empty).fields.map(f=>[f.reported,f.unreported]),Array(5).fill([0,0]));
});
test('old capture or inconsistent coverage never claims zero missing fields',()=>{
 const s=summarizeUsageSnapshot([row(1)],['dsh'],false);
 assert.equal(usageCoverage({records:1}),null);
 for(const change of [a=>a.coverage.input_output.both_reported=2,a=>a.coverage.fields.input.reported=0,a=>{a.coverage.fields.input.reported=0;a.coverage.fields.input.unreported=1;},a=>a.coverage.scope='all_account_requests']){const n=structuredClone(s);change(n);assert.equal(usageCoverage(n),null);}
 const f=new ModularSessionFeed(['codex','dsh']);f.apply(snap(1,[row(1)]));f.disconnect();assert.equal(f.usageSummary.state,'stale');assert.equal(usageCoverage(f.usageSummary).both,1);
});
