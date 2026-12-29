import test from 'node:test';import assert from 'node:assert/strict';
import {attentionView} from '../ui/attention-view.mjs';
const now=100000000,key=i=>i.toString(16).padStart(64,'0');
const runtime=(i,state,age,freshness='recent_record')=>({harness:'codex',session_key:key(i+100),task_key:key(i),state,last_ms:now-age,freshness,conflict:false});
const view=(tasks=[],extra={})=>({mode:'live_linux',monitor_control:{running:true,paused:false},task_observation:{connection_state:'current',tasks},session_feed:{nodes:tasks.map(t=>({harness:t.harness,id:'session:'+t.harness+':'+t.session_key,status:'observed'}))},...extra});
const receipt=(i,state,age,flags={})=>({task_key:key(i),state,last_ms:now-age,to:'dsh',...flags});
test('approval then failure then collector issue then quiet, separate receipt/runtime sources',()=>{
 const data=view([runtime(1,'waiting_approval',1000),runtime(2,'failed',2000,'recorded_terminal'),runtime(3,'running',360000,'stale')],{process_streams:[{health:'unavailable'}],diagnostics:{process:{errors:1}}});
 const receipts={active:true,attention:[receipt(1,'waiting_approval',10000),receipt(4,'failed',10000,{failed:true}),receipt(5,'started',400000,{quiet:true})]};
 const rows=attentionView(data,receipts,{now});
 assert.deepEqual(rows.map(x=>[x.kind,x.source]),[['approval','receipt'],['approval','runtime'],['failure','receipt'],['failure','runtime'],['connection','connection'],['quiet','receipt'],['quiet','runtime']]);
 assert.notEqual(rows[0].key,rows[1].key);assert.equal(rows.at(-1).last_ms,now-360000);
});
test('old/unknown/conflicting observations never turn into actionable live failures or stuck claims',()=>{
 const a=runtime(1,'waiting_approval',400000,'stale'),dup=runtime(2,'waiting_approval',1000),bad={...runtime(3,'failed',1000,'recorded_terminal'),conflict:true},old=runtime(5,'failed',600000,'recorded_terminal'),future=runtime(6,'running',-1);
 const data=view([a,dup,dup,bad,old,future,runtime(7,'running',90000000,'stale')]);
 const rows=attentionView(data,{active:false},{now});assert.equal(rows.length,1);assert.equal(rows[0].kind,'quiet');assert.equal(rows[0].task_key,a.task_key);
 data.session_feed.nodes=[];assert.deepEqual(attentionView(data,{active:false},{now}),[]);
});
test('pause, replay and unstarted guide suppress alerts; disconnected reports only service',()=>{
 const s=view([runtime(1,'waiting_approval',1000)]);const r={active:true,attention:[receipt(2,'waiting_approval',100)]};
 assert.deepEqual(attentionView(s,r,{now,paused:true}),[]);assert.deepEqual(attentionView(s,r,{now,historical:true}),[]);
 assert.deepEqual(attentionView({...s,consumer:{started:false}},r,{now}),[]);
 assert.deepEqual(attentionView(s,r,{now,disconnected:true}).map(x=>x.kind),['connection']);
 assert.deepEqual(attentionView(view([],{process_streams:[{health:'unavailable'}]}),{active:false},{now}),[]);
});
