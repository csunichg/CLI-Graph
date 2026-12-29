// Reproducible synthetic browser test, no real collector/CLI/model.
// Optional --baseline records the old DOM churn; default asserts stable DOM.
import {startGraphServer} from '../graph/local-http.mjs';
import {spawn} from 'node:child_process';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import net from 'node:net';import assert from 'node:assert/strict';
const baseline=process.argv.includes('--baseline'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let size=1,generation=0;const harnesses=['codex','dsh','kimi-code','minimax-code'];
const started=Date.now()-10000;
function snapshot(){
 const now=Date.now();const nodes=Array.from({length:size},(_,i)=>({id:'n'+i,harness:harnesses[i%4],...(i%4===0?{runtime_role:'codex_native'}:{}),status:'observed',first_seen_ms:started+i,last_seen_ms:now,process:{pid:1000+i,start_time_us:10000+i}}));
 const edges=nodes.filter((_,i)=>i>=4&&i%3===0).map((n,i)=>({id:'e'+n.id,from:'n'+(Number(n.id.slice(1))-4),to:n.id,kind:'process_ancestry',confidence:'confirmed',status:'observed',first_seen_ms:started,last_seen_ms:now,os_path:['synthetic','synthetic'],evidence_refs:['fixture:'+i]}));
 return {mode:'live_linux',evidence_class:'synthetic',timestamp_ms:now,fixture_generation:++generation,module_catalog:harnesses.map(id=>({id,enabled:true})),process_streams:[{health:'ready',nodes,edges}],session_feed:{health:'disabled',nodes:[]}};
}
const app=await startGraphServer({start(){},stop(){},snapshot});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'graph-perf-fixture-'));
const reservation=net.createServer();const port=await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',()=>resolve(reservation.address().port));});await new Promise(r=>reservation.close(r));
const executable=process.env.CLI_GRAPH_TEST_BROWSER||(process.platform==='win32'?path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft','Edge','Application','msedge.exe'):'/usr/bin/chromium');
const proc=spawn(executable,['--headless=new',...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'--disable-gpu','--disable-background-networking','--no-first-run','--disable-extensions','--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
let ws;
try{
 let pages;for(let i=0;i<150;i++){try{pages=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(500)})).json();if(pages.some(x=>x.type==='page'))break;}catch{}await sleep(100);}
 assert.ok(pages?.some(x=>x.type==='page'));ws=new WebSocket(pages.find(x=>x.type==='page').webSocketDebuggerUrl);
 await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
 let seq=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
 const cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>{const r=await cmd('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
 const wait=async(expr,limit=200)=>{for(let i=0;i<limit;i++){try{if(await ev(expr))return;}catch{}await sleep(100);}throw Error('DOM condition not met: '+expr+' '+JSON.stringify(await ev("({updates:window.__updates,mut:window.__graphMutations,resources:performance.getEntriesByType('resource').filter(x=>x.name.endsWith('/api/graph')).length,visibility:document.visibilityState,fetch:String(window.fetch).slice(0,180)})")));};
 await cmd('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await cmd('Performance.enable');
 // Observe the app's normal polling path, not an artificial renderer hook.
 const samples=[];
 await cmd('Page.navigate',{url:app.url});await wait("document.querySelectorAll('.node-group').length===1");
 await ev(`(()=>{const realFetch=window.fetch.bind(window);window.__updates=[];window.__graphMutations={added:0,removed:0};new MutationObserver(records=>{for(const r of records){for(const n of r.addedNodes)if(n.nodeType===1)window.__graphMutations.added++;for(const n of r.removedNodes)if(n.nodeType===1)window.__graphMutations.removed++;}}).observe(document.querySelector('#graph'),{childList:true,subtree:true});window.fetch=async(...a)=>{const response=await realFetch(...a);if(a[0]==='/api/graph'){const json=response.json.bind(response);response.json=async()=>{const payload=await json();const start=performance.now(),generation=payload.fixture_generation;setTimeout(()=>{window.__updates.push({generation,ms:performance.now()-start});},0);return payload;};}return response;};return true;})();`);
 for(const count of [1,20,100,300]){
  size=count;await wait("document.querySelectorAll('.node-group').length==="+count,400);
  // Warm two normal polls, then measure four steady-state updates.
  await ev("window.__updates=[]");await wait("window.__updates.length>=2",400);
  await ev("window.__updates=[];window.__graphMutations={added:0,removed:0};window.__first=document.querySelector('.node-group');window.__first.focus({preventScroll:true});document.querySelector('#graphScroll').scrollLeft="+(count>=20?120:0));
  const before=await cmd('Performance.getMetrics'),t=Date.now();await wait("window.__updates.length>=4",400);const after=await cmd('Performance.getMetrics'),elapsed=Date.now()-t;
  const m=await ev("({updates:window.__updates.slice(0,4),mutations:window.__graphMutations,retained:window.__first===document.querySelector('.node-group'),focused:document.activeElement===document.querySelector('.node-group'),scroll:document.querySelector('#graphScroll').scrollLeft,edges:document.querySelectorAll('.graph-edge').length})");
  const task=x=>x.metrics.find(y=>y.name==='TaskDuration')?.value??0;
  const times=m.updates.map(x=>x.ms).sort((a,b)=>a-b);
  samples.push({nodes:count,edges:m.edges,updates:4,medianPostRenderTaskMs:Number(((times[1]+times[2])/2).toFixed(2)),maxPostRenderTaskMs:Number(times.at(-1).toFixed(2)),addedSvgElements:m.mutations.added,removedSvgElements:m.mutations.removed,retained:m.retained,focused:m.focused,scroll:m.scroll,rendererTaskPercent:Number(((task(after)-task(before))*100000/elapsed).toFixed(2))});
  assert.equal(m.focused,true);if(count>=20)assert.equal(m.scroll,120);
  if(!baseline){assert.equal(m.retained,true);assert.equal(m.mutations.added,0);assert.equal(m.mutations.removed,0);}
 }
 if(!baseline){
  await ev("document.querySelector('#groupProcesses').click()");await wait("!document.querySelector('#processGroupOverview').hidden");size=400;
  await wait("Array.from(document.querySelectorAll('.process-group-card strong')).reduce((s,x)=>s+Number(x.textContent),0)===400",400);
  assert.equal(await ev("document.querySelector('#graph').hasAttribute('hidden')"),true);assert.equal(await ev("document.querySelectorAll('.process-group-card').length"),4);
  await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});await wait("innerWidth===390");assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
 }
 console.log(JSON.stringify({mode:baseline?'baseline':'incremental',viewport:'1440×900',samples,optional_group_overview_400_nodes:!baseline,model_calls:0,notes:'response decoded to next browser task after render; synthetic sparse ancestry; renderer TaskDuration divided by elapsed time, not whole-system CPU'},null,2));
}finally{ws?.close();proc.kill();await app.stop();if(proc.exitCode===null)await Promise.race([new Promise(r=>proc.once('exit',r)),sleep(3000)]);try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}catch{console.warn('Temporary browser profile cleanup deferred');}}
