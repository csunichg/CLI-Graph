// Real no-model vendor command proof via the opt-in orchestrator wrapper.
// Caller supplies verified CLI executable and isolated official DSH entry.
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {startGraphServer} from '../graph/local-http.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';
const exec=promisify(execFile);const [codexExecutable,dshEntry]=process.argv.slice(2).map(p=>path.resolve(p));assert.ok(codexExecutable&&dshEntry&&fs.statSync(codexExecutable).isFile()&&fs.statSync(dshEntry).isFile());
const root=fs.mkdtempSync(path.resolve('build/receipt-vendor-proof-')),home=path.join(root,'home');fs.mkdirSync(home);
const env={PATH:process.env.PATH,HOME:home,USERPROFILE:home,CODEX_HOME:path.join(home,'.codex'),DSH_HOME:path.join(home,'.dsh'),XDG_CONFIG_HOME:home,XDG_DATA_HOME:home,XDG_CACHE_HOME:home,TMPDIR:root,TMP:root,TEMP:root,LANG:'C',LC_ALL:'C',TZ:'UTC'};
if(process.platform==='win32')for(const k of ['SystemRoot','WINDIR','SystemDrive','ComSpec'])if(process.env[k])env[k]=process.env[k];
const provider=new PausableProvider(()=>({start(){},stop(){},snapshot(){return {mode:'test_controlled',process_streams:[]};}}));
const app=await startGraphServer(provider,{receiptActors:['local-controller','codex','dsh']});
try{
 const run=async(to,argv)=>exec(process.execPath,['scripts/receipt-run.mjs','--from','local-controller','--to',to,'--confirm-run','--',...argv],{cwd:process.cwd(),env:{...env,CLI_GRAPH_RECEIPT_ORIGIN:app.origin,CLI_GRAPH_RECEIPT_CAPABILITY:app.receiptToken},timeout:20000,maxBuffer:65536});
 const a=await run('codex',[codexExecutable,'--version']);
 const b=await run('dsh',[process.execPath,dshEntry,'--version']);
 const codexVersion=a.stdout.match(/\bcodex(?:-cli)?\s+(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)/i)?.[1];
 const dshVersion=b.stdout.match(/\b0\.4\.0-rc\.1\b/)?.[0];
 assert.ok(codexVersion,'Actual Codex CLI version not confirmed');assert.equal(dshVersion,'0.4.0-rc.1');
 assert.ok(a.stderr.includes('worker result: completed')&&b.stderr.includes('worker result: completed'));
 const receipts=(await(await fetch(app.origin+'/api/graph',{headers:{'X-Graph-Token':app.token}})).json()).task_receipts;
 assert.equal(receipts.tasks.length,2);assert.equal(receipts.events.length,10);assert.equal(receipts.evidence,'authenticated_local_orchestrator_report');
 for(const t of receipts.tasks){assert.equal(t.from,'local-controller');assert.equal(t.outcome,'completed');assert.equal(t.result_observed,true);const events=receipts.events.filter(e=>e.task_key===t.task_key);assert.deepEqual(events.map(e=>e.kind),['dispatched','accepted','started','completed','result_returned']);}
 assert.deepEqual(receipts.tasks.map(t=>t.to).sort(),['codex','dsh']);assert.ok(!JSON.stringify(receipts).includes(codexExecutable)&&!JSON.stringify(receipts).includes(dshEntry)&&!JSON.stringify(receipts).includes('--version')&&!JSON.stringify(receipts).includes(app.receiptToken));
 console.log(JSON.stringify({actual_vendor_cli_no_model:true,explicit_orchestrator:'local-controller',codex_version:codexVersion,dsh_version:dshVersion,real_commands:2,authenticated_receipts:10,command_result_returned:true,vendor_model_task_success_not_asserted:true,model_calls:0}));
}finally{await app.stop();}
