import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {fork} from 'node:child_process';import {once} from 'node:events';
import {TaskReceipts} from '../telemetry/task-receipts.mjs';import {startGraphServer} from '../graph/local-http.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';
const from='local-controller',to='local-worker';
const receipt=(id,sequence,kind,actor=to)=>({schema_version:1,task_id:id,sequence,from,to,actor,kind});
test('receipt gate validates identity, actor, sequence, state, capacity and denies arbitrary data',()=>{
 const r=new TaskReceipts({enabledActors:[from,to],maxTasks:1,maxEvents:3});const id=randomUUID();
 assert.throws(()=>r.accept(receipt(id,1,'accepted')));
 assert.throws(()=>r.accept(receipt(id,1,'dispatched')));
 assert.throws(()=>r.accept({...receipt(id,1,'dispatched',from),prompt:'never keep'}));
 const d=r.accept(receipt(id,1,'dispatched',from));assert.notEqual(d.task_key,id);assert.equal(r.accept(receipt(id,1,'dispatched',from)).duplicate,true);
 assert.throws(()=>r.accept(receipt(id,3,'accepted')));
 assert.throws(()=>r.accept(receipt(id,2,'result_returned')));
 r.accept(receipt(id,2,'accepted'));assert.throws(()=>r.accept(receipt(randomUUID(),1,'dispatched',from)));
 r.accept(receipt(id,3,'waiting_approval'));assert.throws(()=>r.accept(receipt(id,4,'approved',from)));
 assert.equal(r.snapshot().at_capacity,true);assert.ok(!JSON.stringify(r.snapshot()).includes(id));
 r.reset();assert.equal(r.snapshot().tasks.length,0);assert.notEqual(r.accept(receipt(id,1,'dispatched',from)).task_key,d.task_key);
});
const inert=()=>({start(){},stop(){},snapshot(){return {mode:'test_controlled',process_streams:[]};}});
const post=(app,v,token=app.receiptToken,origin=null)=>fetch(app.origin+'/api/integration/receipt',{method:'POST',headers:{'X-Receipt-Token':token||'', 'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:JSON.stringify(v)});
const graph=async app=>(await fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}})).json();
const control=(app,k)=>fetch(app.origin+'/api/monitor/'+k,{method:'POST',headers:{'X-Graph-Token':app.token,Origin:app.origin}});
test('disabled by default; UI capability cannot submit receipts',async()=>{
 const app=await startGraphServer(new PausableProvider(inert));try{assert.equal(app.receiptToken,null);assert.equal((await post(app,receipt(randomUUID(),1,'dispatched',from),app.token)).status,404);assert.equal((await graph(app)).task_receipts.state,'disabled');}finally{await app.stop();}
});
test('actual child IPC dispatch, acknowledgement, approval gate and returned result through HTTP',async()=>{
 const app=await startGraphServer(new PausableProvider(inert),{receiptActors:[from,to]});
 const child=fork(new URL('./receipt-worker.mjs',import.meta.url),[],{stdio:['ignore','ignore','ignore','ipc']});
 const messages=[];const queue=[];child.on('message',m=>queue.length?queue.shift()(m):messages.push(m));
 const next=()=>messages.length?Promise.resolve(messages.shift()):new Promise(r=>queue.push(r));
 const id=randomUUID();const dispatch=receipt(id,1,'dispatched',from);let seq=1;
 try{
  assert.notEqual(app.token,app.receiptToken);assert.equal((await post(app,dispatch,app.token)).status,401);assert.equal((await post(app,dispatch,app.receiptToken,app.origin)).status,401);
  assert.equal((await post(app,dispatch)).status,200);
  child.send({kind:'dispatch',id,values:[2,3,5]});
  for(const kind of ['accepted','waiting_approval']){const m=await next();assert.equal(m.id,id);assert.equal(m.kind,kind);assert.equal((await post(app,receipt(id,++seq,kind))).status,200);}
  assert.equal((await graph(app)).task_receipts.tasks[0].state,'waiting_approval');
  assert.equal((await post(app,receipt(id,seq+1,'started'))).status,400);
  await new Promise(r=>setTimeout(r,30));assert.equal(messages.length,0);
  assert.equal((await post(app,receipt(id,++seq,'approved',from))).status,200);child.send({kind:'approve',id});
  assert.equal((await next()).kind,'started');assert.equal((await post(app,receipt(id,++seq,'started'))).status,200);
  const result=await next();assert.deepEqual(result,{kind:'result',id,result:10});
  assert.equal((await post(app,receipt(id,++seq,'completed'))).status,200);assert.equal((await post(app,receipt(id,++seq,'result_returned'))).status,200);
  const output=(await graph(app)).task_receipts;
  assert.equal(output.evidence,'authenticated_local_orchestrator_report');assert.equal(output.tasks[0].result_observed,true);assert.equal(output.tasks[0].outcome,'completed');assert.equal(output.tasks[0].approval,'approved');assert.equal(output.events.length,7);assert.ok(!JSON.stringify(output).includes(id));assert.ok(!JSON.stringify(output).includes(app.receiptToken));
  assert.equal((await control(app,'pause')).status,200);assert.equal((await post(app,receipt(randomUUID(),1,'dispatched',from))).status,409);assert.equal((await graph(app)).task_receipts.state,'paused');
  assert.equal((await control(app,'resume')).status,200);assert.equal((await graph(app)).task_receipts.tasks.length,0);assert.equal((await post(app,receipt(id,seq,'result_returned'))).status,400);
 }finally{child.send({kind:'stop'});await once(child,'exit');await app.stop();}
},{timeout:10000});
test('approval denial cannot start execution; optional actors must be enabled',()=>{
 const id=randomUUID(),r=new TaskReceipts({enabledActors:[from,to]});
 assert.throws(()=>r.accept({...receipt(id,1,'dispatched',from),to:'dsh'}));
 r.accept(receipt(id,1,'dispatched',from));r.accept(receipt(id,2,'accepted'));
 r.accept(receipt(id,3,'waiting_approval'));r.accept(receipt(id,4,'denied',from));
 assert.throws(()=>r.accept(receipt(id,5,'started')));
 r.accept(receipt(id,5,'cancelled',from));assert.equal(r.snapshot().tasks[0].approval,'denied');
});
test('integration helper submits sequential local receipts only',async()=>{
 const {createReceiptClient}=await import('../scripts/receipt-client.mjs');
 assert.throws(()=>createReceiptClient({origin:'https://example.com',capability:'0'.repeat(64),from,to}));
 const app=await startGraphServer(new PausableProvider(inert),{receiptActors:[from,to]});
 try{const client=createReceiptClient({origin:app.origin,capability:app.receiptToken,from,to});await client.report('dispatched',from);await client.report('accepted',to);await assert.rejects(client.report('result_returned',to));await client.report('started',to);assert.equal((await graph(app)).task_receipts.events.length,3);}finally{await app.stop();}
});
