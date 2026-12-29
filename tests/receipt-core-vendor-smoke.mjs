// Actual packaged Linux process-only core with explicit local orchestrator,
// two real vendor --version commands and authenticated receipt metadata only.
import {spawn,execFile} from 'node:child_process';import {once} from 'node:events';import {promisify} from 'node:util';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';
const exec=promisify(execFile),[core,processDlc,codex,dsh]=process.argv.slice(2).map(p=>path.resolve(p));assert.ok(core&&processDlc&&codex&&dsh);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'graph-vendor-proof-')),home=path.join(temp,'home');fs.mkdirSync(home);
const copied=path.join(temp,'core');fs.cpSync(core,copied,{recursive:true});const env={PATH:process.env.PATH,HOME:home,CODEX_HOME:path.join(home,'.codex'),DSH_HOME:path.join(home,'.dsh'),XDG_CONFIG_HOME:home,XDG_DATA_HOME:home,XDG_CACHE_HOME:home,LANG:'C',LC_ALL:'C',TZ:'UTC',TMPDIR:temp};
let server;
try{
 const installed=JSON.parse((await exec(process.execPath,['scripts/dlc.mjs','install','dsh',path.join(processDlc,'dsh-0.1.0.dlc.json')],{cwd:copied,env})).stdout);assert.equal(installed.status,'installed_disabled');
 server=spawn(process.execPath,['graph/core-server.mjs','--dlc','dsh','--receipts','--duration','25'],{cwd:copied,env,stdio:['ignore','pipe','pipe']});
 const [url,cap]=await new Promise((resolve,reject)=>{let s='';server.stdout.on('data',b=>{s+=b;const a=s.match(/GRAPH_READY (http[^\n]+)/),c=s.match(/GRAPH_RECEIPT_CAPABILITY ([a-f0-9]{64})/);if(a&&c)resolve([new URL(a[1]),c[1]]);});server.once('error',reject);server.once('exit',()=>reject(Error('Packaged graph start failed')));});
 const run=(to,args)=>exec(process.execPath,['scripts/receipt-run.mjs','--from','local-controller','--to',to,'--confirm-run','--',...args],{cwd:copied,env:{...env,CLI_GRAPH_RECEIPT_ORIGIN:url.origin,CLI_GRAPH_RECEIPT_CAPABILITY:cap},timeout:20000,maxBuffer:65536});
 const a=await run('codex',[codex,'--version']),b=await run('dsh',[process.execPath,dsh,'--version']);assert.ok(/\bcodex(?:-cli)?\s+\d+\.\d+\.\d+/i.test(a.stdout));assert.ok(/\b0\.4\.0-rc\.1\b/.test(b.stdout));
 const snapshot=await(await fetch(url.origin+'/api/graph',{headers:{'X-Graph-Token':url.hash.slice(1)}})).json();
 assert.equal(snapshot.session_feed.health,'disabled');assert.equal(snapshot.task_receipts.tasks.length,2);assert.equal(snapshot.task_receipts.events.length,10);assert.ok(snapshot.task_receipts.tasks.every(t=>t.result_observed&&t.outcome==='completed'));assert.ok(!JSON.stringify(snapshot.task_receipts).includes(cap)&&!JSON.stringify(snapshot.task_receipts).includes(codex)&&!JSON.stringify(snapshot.task_receipts).includes(dsh));
 console.log(JSON.stringify({actual_packaged_core:true,actual_vendor_cli_commands:2,receipt_events:10,session_collection_disabled:true,explicit_local_controller:true,model_calls:0}));
}finally{if(server&&server.exitCode===null){const closed=once(server,'close');server.kill('SIGINT');await closed;}fs.rmSync(temp,{recursive:true,force:true});}
