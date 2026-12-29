import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {runReceiptCommand,workerEnvironment} from '../scripts/receipt-command.mjs';import {createReceiptClient} from '../scripts/receipt-client.mjs';import {startGraphServer} from '../graph/local-http.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';
const from='local-controller',to='local-worker',inert=()=>({start(){},stop(){},snapshot(){return {mode:'test_controlled',process_streams:[]};}});
const create=async()=>{const app=await startGraphServer(new PausableProvider(inert),{receiptActors:[from,to]});const client=createReceiptClient({origin:app.origin,capability:app.receiptToken,from,to});return {app,client};};
const get=async app=>(await(await fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}})).json()).task_receipts;
test('explicit command approval required, cannot send capability to worker, never runs shell',async()=>{
 await assert.rejects(runReceiptCommand({argv:[process.execPath,'-e','process.exit(0)']}),/EXPLICIT_COMMAND_CONFIRMATION_REQUIRED/);
 assert.deepEqual(workerEnvironment({Path:'x',CLI_GRAPH_RECEIPT_CAPABILITY:'secret',cli_graph_receipt_origin:'secret',GRAPH_RECEIPT_CAPABILITY:'secret','X-Receipt-Token':'secret'}),{Path:'x'});
});
test('actual local worker command dispatch, accepted by adapter, spawn, deliver and result receipt',async()=>{
 const {app,client}=await create();let out='',delivered=false;
 try{
  const r=await runReceiptCommand({client,from,to,confirmed:true,argv:[process.execPath,'-e','console.log("public-worker-result")'],stdio:['ignore','pipe','pipe'],onChild:c=>{c.stdout.on('data',b=>out+=b);c.stderr.resume();},approval:async()=>true,deliver:async status=>{assert.equal(out.trim(),'public-worker-result');assert.equal(status.exitCode,0);delivered=true;}});
  assert.equal(r.trackingComplete,true);assert.ok(delivered&&r.started);
  const s=await get(app);assert.deepEqual(s.events.map(e=>e.kind),['dispatched','accepted','waiting_approval','approved','started','completed','result_returned']);assert.equal(s.tasks[0].outcome,'completed');assert.ok(!JSON.stringify(s).includes('public-worker-result'));assert.ok(!JSON.stringify(s).includes(process.execPath));
 }finally{await app.stop();}
});
test('denied approval or unavailable approval cannot start worker',async()=>{
 for(const approve of [async()=>false,async()=>{throw Error('no decision');}]){
  const {app,client}=await create();let spawned=false;
  try{const r=await runReceiptCommand({client,from,to,confirmed:true,argv:[process.execPath,'-e','process.exit(0)'],approval:approve,onChild:()=>{spawned=true;},deliver:async status=>assert.equal(status.started,false)});assert.equal(r.state,'cancelled');assert.equal(spawned,false);const s=await get(app);assert.equal(s.tasks[0].outcome,'cancelled');assert.ok(!s.events.some(e=>e.kind==='started'));}finally{await app.stop();}
 }
});
test('spawn failure receives failed; tracking loss after actual spawn never retries or stops worker',async()=>{
 const {app,client}=await create();
 try{const r=await runReceiptCommand({client,from,to,confirmed:true,argv:['__cli_graph_nonexistent__'],stdio:'ignore',deliver:async status=>assert.equal(status.state,'failed')});assert.equal(r.started,false);const s=await get(app);assert.equal(s.tasks[0].outcome,'failed');}finally{await app.stop();}
 const f=await create();let count=0;
 try{
  const mock={report:async(kind,actor)=>{if(kind==='started')throw Error('paused');return f.client.report(kind,actor);}};
  const r=await runReceiptCommand({client:mock,from,to,confirmed:true,argv:[process.execPath,'-e','process.exit(0)'],stdio:'ignore',onChild:()=>count++,deliver:async status=>assert.equal(status.exitCode,0)});assert.equal(count,1);assert.equal(r.state,'completed');assert.equal(r.trackingComplete,false);const s=await get(f.app);assert.deepEqual(s.events.map(e=>e.kind),['dispatched','accepted']);
 }finally{await f.app.stop();}
});
test('if delivery fails, adapter never invents result returned',async()=>{
 const {app,client}=await create();
 try{await assert.rejects(runReceiptCommand({client,from,to,confirmed:true,argv:[process.execPath,'-e','process.exit(0)'],stdio:'ignore',deliver:async()=>{throw Error('return channel failed');}}),/return channel failed/);const s=await get(app);assert.equal(s.tasks[0].state,'completed');assert.equal(s.tasks[0].result_observed,false);}
 finally{await app.stop();}
});
