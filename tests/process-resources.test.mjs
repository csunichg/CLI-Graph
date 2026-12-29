import test from 'node:test';import assert from 'node:assert/strict';import {ModularSnapshotAdapter} from '../collector/modular-adapter.mjs';import {ProcessResourceLedger} from '../telemetry/process-resources.mjs';import {resourceView,observedTaskSpan,observedReceiptSpan} from '../ui/resource-view.mjs';
const adapter=()=>new ModularSnapshotAdapter({host_id:'fixture-host',boot_id:'fixture-boot',enabledModules:['codex'],evidence_class:'synthetic'});
const row=(pid,start,cpu,mem,clock=1000)=>({pid,start_time_us:start,parent_pid:null,parent_start_time_us:null,role:'target',harness:'codex',resource_sample:{clock_ms:clock,cpu_time_us:cpu,resident_bytes:mem}});
const raw=(seq,rows,instance='fixture')=>({kind:'p0_process_snapshot',collector_instance_id:instance,sequence:seq,snapshot_id:instance+'-'+seq,observed_at_ms:10000+seq*1000,source:'cli-graph-linux-modular',scope:'module-scoped-v1',enabled_modules:['codex'],quality:'complete_os_listing',native_listing_complete:true,classification_degraded:false,rows,exit_evidence:[]});
function fixture(){const a=adapter(),l=new ProcessResourceLedger();return {l,apply:s=>{l.apply(s,a.convert(s));return l.snapshot();}};}
test('resource sample requires validated target identity, first CPU unknown, one-core percentage from monotonic delta',()=>{
 const {apply}=fixture();let x=apply(raw(1,[row(33,1000,200000,1024,1000),{...row(44,1000,100,1024),role:'ancestor',harness:null}]));
 assert.equal(x.rows.length,1);assert.equal(x.rows[0].cpu_percent,null);assert.equal(x.rows[0].resident_bytes,1024);
 x=apply(raw(2,[row(33,1000,1700000,2048,2000)]));assert.equal(x.rows[0].cpu_percent,150);assert.equal(x.rows[0].resident_bytes,2048);
 const v=resourceView(x);assert.equal(v.groups[0].cpu_percent,150);assert.equal(v.groups[0].memory_count,1);
});
test('PID reuse, source gap, clock reversal and counter reset cannot create CPU percentages',()=>{
 const {apply,l}=fixture();apply(raw(1,[row(33,1000,100,1024)]));assert.equal(apply(raw(2,[row(33,2000,500000,1024,2000)])).rows[0].cpu_percent,null);
 assert.equal(apply(raw(4,[row(33,2000,900000,1024,4000)])).rows[0].cpu_percent,null);
 assert.equal(apply(raw(5,[row(33,2000,910000,1024,3500)])).rows[0].cpu_percent,null);
 assert.equal(apply(raw(6,[row(33,2000,10,1024,4500)])).rows[0].cpu_percent,null);
 l.disconnect();assert.equal(l.snapshot().state,'stale');assert.equal(apply(raw(7,[row(33,2000,1000,1024,5500)])).rows[0].cpu_percent,null);
 assert.equal(apply(raw(1,[row(33,2000,9000,1024,1000)],'second')).rows[0].cpu_percent,null);
});
test('missing/invalid/duplicate target values remain unknown, coverage is explicit; synthetic not accepted as live',()=>{
 const {apply}=fixture();const v=apply(raw(1,[row(33,1000,null,null,1000),row(44,1000,-1,-2,1000),row(55,1000,100,100,1000),row(55,1000,200,200,1000)]));
 assert.equal(v.state,'unknown');assert.equal(v.eligible_by_module.codex,2);assert.deepEqual(v.rows.map(x=>[x.cpu_percent,x.resident_bytes]),[[null,null],[null,null]]);
 const ui=resourceView(v);assert.equal(ui.groups[0].cpu_percent,null);assert.equal(ui.groups[0].resident_bytes,null);assert.equal(ui.groups[0].eligible,2);
 assert.equal(resourceView({...v,source:'synthetic_demo'}).rows.length,0);assert.equal(resourceView({...v,source:'synthetic_demo'},{demo:true}).groups[0].eligible,2);
});

test('recorded span is bounded by actual events, never extrapolated or inferred from missing starts',()=>{
 assert.equal(observedTaskSpan({event_count:2,missing_start:false,conflict:false,first_ms:100,last_ms:500}),400);
 for(const t of [{event_count:1,missing_start:false,first_ms:100,last_ms:100},{event_count:2,missing_start:true,first_ms:100,last_ms:500},{event_count:2,missing_start:false,conflict:true,first_ms:100,last_ms:500},{event_count:2,missing_start:false,first_ms:500,last_ms:100}])assert.equal(observedTaskSpan(t),null);
 assert.equal(observedReceiptSpan([{sequence:1,received_at_ms:100},{sequence:2,received_at_ms:300}]),200);
 assert.equal(observedReceiptSpan([{sequence:1,received_at_ms:300},{sequence:2,received_at_ms:100}]),null);
 assert.equal(observedReceiptSpan([{sequence:1,received_at_ms:100},{sequence:3,received_at_ms:300}]),null);
});
