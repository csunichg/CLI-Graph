import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {TaskReceipts} from '../telemetry/task-receipts.mjs';import {receiptFlowView} from '../ui/receipt-flow.mjs';
const actors=['codex','dsh','kimi-code','minimax-code','local-controller','local-worker'];
function fixture(){let now=10000;const r=new TaskReceipts({enabledActors:actors,clock:()=>now++});const task=(from='codex',to='dsh')=>{const id=randomUUID();let i=0;return kind=>r.accept({schema_version:1,task_id:id,sequence:++i,from,to,actor:['dispatched','approved','denied','cancelled'].includes(kind)?from:to,kind});};return {r,task,now:()=>now};}
test('dispatch alone or rejected-before-acceptance never becomes a directed flow',()=>{
 const {r,task,now}=fixture();const a=task();a('dispatched');let v=receiptFlowView(r.snapshot(),{now:now()});assert.equal(v.unconfirmed,1);assert.equal(v.confirmed,0);assert.deepEqual(v.pairs,[]);assert.equal(v.rows[0].accepted,false);assert.equal(v.rows[0].motion,null);
 a('failed');a('result_returned');v=receiptFlowView(r.snapshot(),{now:now()});assert.equal(v.unconfirmed,1);assert.deepEqual(v.pairs,[]);assert.equal(v.rows[0].returned,false);assert.equal(v.rows[0].motion,null);assert.equal(v.attention[0].failed,true);
});
test('paired receipt confirms actor-level direction; fresh acceptance and return are distinct',()=>{
 const {r,task,now}=fixture();const a=task();a('dispatched');a('accepted');a('started');let v=receiptFlowView(r.snapshot(),{now:now()});assert.equal(v.confirmed,1);assert.equal(v.pairs[0].id,'codex>dsh');assert.equal(v.pairs[0].motion,'outbound');assert.equal(v.pairs[0].working,1);
 a('completed');a('result_returned');v=receiptFlowView(r.snapshot(),{now:now()});assert.equal(v.pairs[0].returned,1);assert.equal(v.pairs[0].motion,'return');assert.equal(v.pairs[0].ended,1);
 for(const opts of [{paused:true},{disconnected:true},{replay:true},{now:now()+6000}])assert.equal(receiptFlowView(r.snapshot(),{now:now(),...opts}).pairs[0].motion,null);
 assert.equal(receiptFlowView(r.snapshot({paused:true}),{now:now()}).active,false);r.reset();assert.equal(receiptFlowView(r.snapshot(),{now:now()}).confirmed,0);
});
test('many tasks aggregate only by verified directed actor pair, waiting and opposite direction separate',()=>{
 const {r,task,now}=fixture();for(const [from,to] of [['codex','dsh'],['codex','dsh'],['dsh','codex'],['codex','kimi-code']]){const a=task(from,to);a('dispatched');a('accepted');if(to==='dsh')a('waiting_approval');}
 const v=receiptFlowView(r.snapshot(),{now:now()});assert.equal(v.confirmed,4);assert.equal(v.pairs.length,3);const d=v.pairs.find(p=>p.id==='codex>dsh');assert.equal(d.count,2);assert.equal(d.waiting,2);assert.ok(v.pairs.some(p=>p.id==='dsh>codex'));
});
test('reject corrupt snapshot, summary without paired evidence, reordered or foreign events, oversized arrays',()=>{
 const {r,task,now}=fixture();const a=task();a('dispatched');a('accepted');const original=r.snapshot();
 for(const change of [s=>s.events.pop(),s=>s.events.reverse(),s=>s.events[1].actor='codex',s=>s.events[1].from='kimi-code',s=>s.tasks[0].sequence=5,s=>s.events[1].kind='result_returned']){const s=structuredClone(original);change(s);const v=receiptFlowView(s,{now:now()});assert.equal(v.confirmed,0);assert.equal(v.invalid,1);}
 const reversedClock=structuredClone(original);reversedClock.events[1].received_at_ms=reversedClock.events[0].received_at_ms-1;reversedClock.tasks[0].last_ms=reversedClock.events[1].received_at_ms;assert.equal(receiptFlowView(reversedClock,{now:now()}).pairs[0].motion,null);
 assert.equal(receiptFlowView({...original,tasks:[original.tasks[0],original.tasks[0]]},{now:now()}).confirmed,0);
 assert.equal(receiptFlowView({...original,evidence:'process_ancestry'},{now:now()}).available,false);assert.equal(receiptFlowView({...original,tasks:Array(129).fill(original.tasks[0])}).available,false);
});

test('waiting approval outranks newer completed receipt; both views use the same validated row motion',()=>{
 const {r,task,now}=fixture();const a=task(),b=task(),c=task();a('dispatched');a('accepted');const waiting=a('waiting_approval');b('dispatched');b('accepted');b('started');b('completed');const done=b('result_returned');c('dispatched');c('accepted');c('failed');const failed=c('result_returned');
 const v=receiptFlowView(r.snapshot(),{now:now()});assert.equal(v.rows[0].state,'waiting_approval');assert.equal(v.rows[0].motion,null);assert.equal(v.rows[1].failed,true);assert.equal(v.rows[2].state,'result_returned');assert.equal(v.pairs[0].target.task_key,v.rows[0].task_key);assert.notEqual(v.pairs[0].latest.task_key,v.pairs[0].target.task_key);assert.equal(v.attention.length,2);
 for(const options of [{paused:true},{replay:true},{disconnected:true}]){const x=receiptFlowView(r.snapshot(),{now:now(),...options});assert.equal(x.attention.length,0);assert.ok(x.rows.every(t=>!t.motion));assert.ok(x.pairs.every(p=>!p.motion));}
});
test('quiet receipt is only time-since-last-event, not a task failure; clock reversal is not quiet or moving',()=>{
 const {r,task,now}=fixture();const a=task();a('dispatched');a('accepted');a('started');const v=receiptFlowView(r.snapshot(),{now:now()+300000});assert.equal(v.rows[0].quiet,true);assert.equal(v.rows[0].failed,false);assert.equal(v.rows[0].state,'started');assert.equal(v.rows[0].motion,null);assert.equal(v.attention.length,1);const older=receiptFlowView(r.snapshot(),{now:now()-10000});assert.equal(older.rows[0].quiet,false);assert.equal(older.rows[0].motion,null);
});
