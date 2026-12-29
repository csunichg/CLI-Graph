// Runs on Windows only. Known test-owned children execute only a timer, never
// an AI CLI or an account/model request. Do not run this against private logs.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn} from 'node:child_process';import readline from 'node:readline';import assert from 'node:assert/strict';
import {root} from '../collector/feed.mjs';import {nativeProcessPlan} from '../modules/native-process-plan.mjs';import {ModularSnapshotAdapter} from '../collector/modular-adapter.mjs';
import {ProcessResourceLedger} from '../telemetry/process-resources.mjs';
if(process.platform!=='win32')throw Error('WINDOWS_NATIVE_SMOKE_REQUIRES_WINDOWS');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cli-graph-win-native-fixture-'));
const portable=path.join(root,'tools','dotnet10','dotnet.exe'),exe=fs.existsSync(portable)?portable:'dotnet.exe',dll=path.join(root,'build','modular-windows-probe','ModularWindowsProbe.dll');
assert.ok(fs.existsSync(dll),'build Windows modular probe first');
const children=[];
function launch(exe,args){const p=spawn(exe,args,{stdio:'ignore',windowsHide:true});children.push(p);return p;}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function watch(dlcs,seconds,onRow,codexEnabled=true){
 const plan=nativeProcessPlan({dlcs,codexEnabled,platform:'win32'}),a=new ModularSnapshotAdapter({source:'cli-graph-windows-modular',enabledModules:plan.enabled,host_id:'controlled-fixture-host',boot_id:'controlled-fixture-boot'});
 const proc=spawn(exe,[dll,'--watch',String(seconds),...plan.arguments],{stdio:['ignore','pipe','ignore'],windowsHide:true});children.push(proc);
 const resources=new ProcessResourceLedger();const lines=readline.createInterface({input:proc.stdout,crlfDelay:Infinity});let n=0;
 const exit=new Promise((resolve,reject)=>{proc.once('error',reject);proc.once('close',resolve);});
 for await(const line of lines){const raw=JSON.parse(line);assert.ok(raw.native_listing_complete);const events=a.convert(raw);resources.apply(raw,events);assert.ok(!line.includes('cli-graph-win-native-fixture-')&&!line.includes('node_modules'));await onRow(raw,++n,resources.snapshot());}
 assert.equal(await exit,0);assert.equal(n,seconds);
}
try{
 const codex=path.join(tmp,'codex.exe');fs.copyFileSync(process.execPath,codex);
 const dsh=path.join(tmp,'node_modules','@deepseek-ai','dsh','lib','bin.js');fs.mkdirSync(path.dirname(dsh),{recursive:true});fs.writeFileSync(dsh,'setTimeout(()=>{},30000);\n');
 // Controlled stand-in for the official desktop wrapper: no vendor executable
 // or model is used; a copy of Node hosts a timer at the exact packaged path.
 const desktop=path.join(tmp,'DeepSeek Harness.exe');fs.copyFileSync(process.execPath,desktop);
 const packaged=path.join(tmp,'resources','app.asar','dsh','node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js');fs.mkdirSync(path.dirname(packaged),{recursive:true});fs.writeFileSync(packaged,'setTimeout(()=>{},30000);\n');
 const c=launch(codex,['-e','setTimeout(()=>{},30000)']),d=launch(process.execPath,[dsh]),dd=launch(desktop,['--expose-internals',packaged]),lookalike=launch(desktop,[packaged]);await sleep(700);
 assert.ok([c,d,dd,lookalike].every(p=>p.pid&&p.exitCode===null));
 await watch([],2,(raw,i,resource)=>{const row=raw.rows.find(r=>r.pid===c.pid&&r.harness==='codex');assert.ok(row);assert.ok(row.resource_sample&&Number.isSafeInteger(row.resource_sample.cpu_time_us)&&row.resource_sample.cpu_time_us>=0);assert.ok(row.resource_sample.resident_bytes===null||row.resource_sample.resident_bytes>0);assert.ok(raw.rows.filter(r=>r.role==='ancestor').every(r=>!Object.hasOwn(r,'resource_sample')));if(i===2){const r=resource.rows.find(r=>r.pid===c.pid&&r.start_time_us===row.start_time_us);assert.ok(r&&Number.isFinite(r.cpu_percent));}assert.ok(!raw.rows.some(r=>[d.pid,dd.pid,lookalike.pid].includes(r.pid)&&r.harness==='dsh'));});
 await watch(['dsh'],2,raw=>{assert.deepEqual(raw.enabled_modules,['dsh']);assert.ok(raw.rows.some(r=>r.pid===d.pid&&r.harness==='dsh'));assert.ok(raw.rows.some(r=>r.pid===dd.pid&&r.harness==='dsh'));assert.ok(!raw.rows.some(r=>r.role==='target'&&r.harness==='codex'));},false);
 let exited=false;
 await watch(['dsh'],5,(raw,i)=>{if(i===1){assert.ok(raw.rows.some(r=>r.pid===c.pid&&r.harness==='codex'));assert.ok(raw.rows.some(r=>r.pid===d.pid&&r.harness==='dsh'));assert.ok(raw.rows.some(r=>r.pid===dd.pid&&r.harness==='dsh'));assert.ok(!raw.rows.some(r=>r.pid===lookalike.pid&&r.harness==='dsh'));d.kill();}
 if(raw.exit_evidence.some(e=>e.pid===d.pid&&e.harness==='dsh'))exited=true;});
 assert.equal(exited,true);
 console.log(JSON.stringify({nativeCPU:true,nativeWorkingSet:'verified when OS provides it; unknown otherwise',verified:'controlled_windows_process_only',core_exclusion:true,enabled_dsh:true,non_codex_independent:true,dsh_desktop_selector:true,dsh_desktop_lookalike_excluded:true,two_listing_exit:true,model_calls:0}));
}finally{for(const p of children)if(p.exitCode===null&&!p.killed)p.kill();await sleep(300);fs.rmSync(tmp,{recursive:true,force:true});}
