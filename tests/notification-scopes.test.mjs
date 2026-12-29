import test from 'node:test';import assert from 'node:assert/strict';import {NotificationGate} from '../telemetry/notification-gate.mjs';
const k=n=>n.toString(16).padStart(64,'0');
const a=(i,kind='completed',h='codex',session=1,task=1,time=10000)=>({harness:h,session_key:k(session),task_key:k(task),event_key:k(100+i),kind,occurred_at_ms:time});
const task=(h,session,t,project,scope='current_session_workspace')=>({harness:h,session_key:k(session),task_key:k(t),project_keys:project===null?[]:[k(project)],project_scope:scope});
const rt=(timeline,tasks=[],extra={})=>({mode:'live_linux',now:10000,localMinute:720,generation:1,processHealth:'ready',taskObservation:{evidence_class:'runtime_metadata',connection_state:'current',capable_modules:['codex','dsh'],timeline,tasks},...extra});
const rec=(i,kind,actor='dsh',time=10000)=>({task_key:k(44),from:'codex',to:'dsh',actor,kind,sequence:i,received_at_ms:time});
const rc=(events,extra={})=>rt([],[],{taskReceipts:{state:'enabled',evidence:'authenticated_local_orchestrator_report',events},...extra});
test('module, exact task/session and current-workspace scopes intersect, no historical inference',()=>{
 const g=new NotificationGate();g.setScope({module:'codex',projectKey:k(9),taskRef:'runtime:codex:'+k(1)+':'+k(1)});g.setTopics(['failed']);g.setEnabled(true,9000);g.ingest(rt([]));
 const rows=[a(1,'completed'),a(2,'failed','dsh'),a(3,'failed','codex',2),a(4,'failed','codex',1,2),a(5,'failed')];
 const tasks=[task('codex',1,1,9),task('codex',2,1,9),task('codex',1,2,9),task('dsh',1,1,9)];
 const groups=g.ingest(rt(rows,tasks));assert.equal(groups.length,1);assert.equal(groups[0].count,1);assert.equal(groups[0].focus_ref,'runtime:codex:'+k(1)+':'+k(1));assert.deepEqual(g.ingest(rt(rows,tasks)),[]);
 const h=new NotificationGate();h.setScope({projectKey:k(9)});h.setEnabled(true,9000);h.ingest(rt([]));assert.deepEqual(h.ingest(rt([a(6)], [task('codex',1,1,9,'historical')])),[]);
});
test('quiet hours cross midnight and muted events never replay after end',()=>{
 const g=new NotificationGate();g.setQuietHours({start:22*60,end:8*60});g.setEnabled(true,9000);g.ingest(rt([]));
 assert.deepEqual(g.ingest(rt([a(1)],[],{localMinute:23*60})),[]);assert.deepEqual(g.ingest(rt([a(1),a(2)],[],{localMinute:7*60})),[]);
 const next=g.ingest(rt([a(1),a(2),a(3)],[],{localMinute:8*60}));assert.equal(next[0].count,1);
 g.setQuietHours({start:600,end:660});assert.deepEqual(g.ingest(rt([a(4)],[],{localMinute:600})),[]);assert.equal(g.ingest(rt([a(4),a(5)],[],{localMinute:660}))[0].count,1);
 assert.throws(()=>g.setQuietHours({start:0,end:0}));
});
test('authenticated receipt reports have separate baseline, explicit attribution and click ref',()=>{
 const g=new NotificationGate();g.setScope({module:'dsh',taskRef:'receipt:'+k(44)});g.setEnabled(true,9000);
 g.ingest(rc([rec(1,'completed')]));assert.deepEqual(g.ingest(rc([rec(1,'completed'),rec(2,'approved','codex'),rec(3,'failed','codex')])),[]);
 const r=g.ingest(rc([rec(1,'completed'),rec(4,'waiting_approval')]));assert.equal(r.length,1);assert.equal(r[0].source,'receipt');assert.equal(r[0].focus_ref,'receipt:'+k(44));assert.equal(r[0].harness,'dsh');assert.deepEqual(g.ingest(rc([rec(4,'waiting_approval')])),[]);
 g.setScope({projectKey:k(9)});g.ingest(rc([]));assert.deepEqual(g.ingest(rc([rec(5,'completed')])),[]);
});
test('only sustained actual connection loss after healthy state alerts once; never on startup or pause',()=>{
 const g=new NotificationGate({outageMs:2000,enabledTopics:['connection']});g.setEnabled(true,9000);
 const bad=now=>rt([],[],{now,processHealth:'unavailable',connectionLost:true});
 assert.deepEqual(g.ingest(bad(10000)),[]);assert.deepEqual(g.ingest(bad(13000)),[]);
 g.ingest(rt([],[],{now:14000}));assert.deepEqual(g.ingest(bad(15000)),[]);assert.deepEqual(g.ingest(bad(16999)),[]);
 const z=g.ingest(bad(17000));assert.equal(z.length,1);assert.equal(z[0].source,'connection');assert.deepEqual(g.ingest(bad(20000)),[]);
 g.ingest(rt([],[],{now:21000}));g.ingest(bad(22000));g.ingest(rt([],[],{now:23000,paused:true}));
 assert.deepEqual(g.ingest(bad(25000)),[]);
});
test('receipt/historical faults, disable and scope changes never produce backlog',()=>{
 const g=new NotificationGate();g.setEnabled(true,9000);g.ingest(rc([]));
 assert.deepEqual(g.ingest(rc([rec(1,'completed')],{mode:'replay_capture'})),[]);assert.deepEqual(g.ingest(rc([rec(1,'completed')])),[]);
 g.setScope({module:'codex'});g.ingest(rc([rec(2,'completed')]));assert.deepEqual(g.ingest(rc([rec(2,'completed'),rec(3,'completed')])),[]);
 g.setEnabled(false);assert.deepEqual(g.ingest(rc([rec(4,'failed')])),[]);
});
