// Controlled Linux NO-MODEL process discovery to authenticated HTTP payload.
// Not real CLI model workload, not browser rendering or native desktop acceptance.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
import {ModularLinuxLive} from '../collector/modular-linux.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';import {startGraphServer} from '../graph/local-http.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'graph-latency-')),fixture=path.join(dir,'node_modules/@openai/codex/bin/codex.js');fs.mkdirSync(path.dirname(fixture),{recursive:true});fs.writeFileSync(fixture,'setInterval(()=>{},1000);');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),samples=[];let app,child;
const stopChild=async()=>{if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'close');child.kill('SIGTERM');await done;}child=null;};
try{
 app=await startGraphServer(new PausableProvider(()=>new ModularLinuxLive({dlcs:[],installedOnly:true})));
 const graph=async()=>{const r=await fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}});assert.equal(r.status,200);return r.json();};
 for(let i=0;i<50;i++){const s=await graph();if(s.process_streams?.some(x=>x.health==='ready'))break;await sleep(100);}
 for(let i=0;i<20;i++){
  await sleep((i*67)%400);const start=performance.now();child=spawn(process.execPath,[fixture],{stdio:'ignore'});await once(child,'spawn');let found=false;
  for(let j=0;j<50;j++){const snap=await graph();assert.equal(snap.session_feed.health,'disabled');if(snap.process_streams.flatMap(x=>x.nodes).some(x=>x.process?.pid===child.pid&&x.harness==='codex'&&x.status==='observed')){samples.push(Math.round((performance.now()-start)*1000)/1000);found=true;break;}await sleep(100);}
  assert.ok(found,'Controlled process not observed within polling limit');await stopChild();
 }
 const sorted=[...samples].sort((a,b)=>a-b),p95=sorted[Math.ceil(sorted.length*.95)-1];
 console.log(JSON.stringify({evidence_class:'controlled_real_linux_os_and_local_authenticated_http',samples:samples.length,metric:'spawn_to_first_http_payload_observed_pid',poll_ms:100,p50_ms:sorted[Math.ceil(sorted.length*.5)-1],p95_ms:p95,max_ms:sorted.at(-1),samples_ms:samples,target_p95_ms:2000,pass:p95<=2000,actual_vendor_models:0}));
 assert.ok(p95<=2000);
}finally{await stopChild();await app?.stop();fs.rmSync(dir,{recursive:true,force:true});}
