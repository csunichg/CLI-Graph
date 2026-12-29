import test from 'node:test';import assert from 'node:assert/strict';
import {startGraphServer} from '../graph/local-http.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';
const provider=()=>new PausableProvider(()=>({start(){},stop(){},snapshot(){return {mode:'controlled_fixture'};}}));
test('tray control state is read-only and shutdown defaults disabled',async()=>{
 const a=await startGraphServer(provider());try{
  const auth={'X-Graph-Token':a.token,Origin:a.origin};
  assert.equal((await fetch(a.origin+'/api/monitor/state')).status,401);
  const state=await(await fetch(a.origin+'/api/monitor/state',{headers:auth})).json();assert.equal(state.generation,1);assert.equal(state.paused,false);
  assert.equal((await fetch(a.origin+'/api/monitor/shutdown',{method:'POST',headers:auth})).status,404);
 }finally{await a.stop();}
});
test('opt-in shutdown requires local origin/token and empty body, stops own provider',async()=>{
 const p=provider();let a,done=false;a=await startGraphServer(p,{onShutdown:async()=>{await a.stop();done=true;}});
 const post=(headers,body)=>fetch(a.origin+'/api/monitor/shutdown',{method:'POST',headers,...(body?{body}:{})});
 const auth={'X-Graph-Token':a.token,Origin:a.origin};
 try{
  assert.equal((await post({})).status,403);
  assert.equal((await post({'X-Graph-Token':a.token})).status,403);
  assert.equal((await post(auth,'x')).status,400);assert.equal(p.snapshot().monitor_control.running,true);
  assert.equal((await post(auth)).status,200);
  for(let i=0;i<50&&!done;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(done,true);assert.equal(p.snapshot().monitor_control.running,false);
 }finally{await a.stop();}
});
