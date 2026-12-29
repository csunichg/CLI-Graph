import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {TaskReceipts} from '../telemetry/task-receipts.mjs';import {receiptFlowView} from '../ui/receipt-flow.mjs';import {receiptMap} from '../ui/receipt-map.mjs';
const actors=['codex','dsh','kimi-code','minimax-code','local-controller','local-worker'];
function fixture(){let now=10000;const r=new TaskReceipts({enabledActors:actors,clock:()=>now++});function task(from,to,kinds){const id=randomUUID();let sequence=0;for(const kind of kinds)r.accept({schema_version:1,task_id:id,sequence:++sequence,from,to,actor:['dispatched','approved','denied','cancelled'].includes(kind)?from:to,kind});}return {r,task,now:()=>now};}
test('directed actor map excludes dispatch-only, invalid and pre-acceptance failed reports',()=>{
 const {r,task,now}=fixture();task('codex','dsh',['dispatched']);task('kimi-code','dsh',['dispatched','failed','result_returned']);
 assert.equal(receiptMap(receiptFlowView(r.snapshot(),{now:now()})).edges.length,0);
 task('codex','minimax-code',['dispatched','accepted','started']);
 const v=receiptFlowView(r.snapshot(),{now:now()}),m=receiptMap(v);assert.equal(m.edges.length,1);assert.deepEqual(m.nodes.map(x=>x.id),['codex','minimax-code']);assert.match(m.edges[0].path,/^M [\d.]+ [\d.]+ Q /);
 const trace=m.edges[0].target.trace;assert.deepEqual(trace.map(x=>x.kind),['dispatched','accepted','started']);assert.deepEqual(trace.map(x=>x.sequence),[1,2,3]);
 const damaged=structuredClone(r.snapshot());damaged.events=damaged.events.filter(x=>x.kind!=='accepted');assert.equal(receiptMap(receiptFlowView(damaged)).edges.length,0);
});
test('reciprocal confirmed edges have distinct paths and no inferred transitive edge',()=>{
 const {r,task,now}=fixture();task('codex','dsh',['dispatched','accepted']);task('dsh','codex',['dispatched','accepted']);task('dsh','kimi-code',['dispatched','accepted','started','completed','result_returned']);
 const v=receiptFlowView(r.snapshot(),{now:now()}),m=receiptMap(v);assert.equal(m.edges.length,3);assert.notEqual(m.edges.find(x=>x.id==='codex>dsh').path,m.edges.find(x=>x.id==='dsh>codex').path);assert.ok(!m.edges.some(x=>x.id==='codex>kimi-code'));assert.equal(m.edges.find(x=>x.id==='dsh>kimi-code').motion,'return');
 const paused=receiptMap(receiptFlowView(r.snapshot(),{now:now(),paused:true}));assert.ok(paused.edges.every(x=>x.motion===null));assert.deepEqual(paused.edges.map(x=>x.path),m.edges.map(x=>x.path));
});
