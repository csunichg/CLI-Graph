// Actual browser test, synthetic diagnosis only; no model or private session.
import {startGraphServer} from '../graph/local-http.mjs';
import {PausableProvider} from '../collector/pausable-provider.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),key='a'.repeat(64),task='b'.repeat(64),now=()=>Date.now();
const log=new DiagnosticLog();
log.add('collector_start',{time_ms:now()-7200000});
log.add('module_abi_mismatch',{time_ms:now(),module_id:'minimax-code',project_key:key,task_key:task,expected_abi:127,actual_abi:137});
log.add('collector_connection_lost',{time_ms:now(),module_id:'codex'});
const provider=new PausableProvider(()=>({start(){},stop(){},clearDiagnostics(){log.clear();},snapshot(){return {mode:process.platform==='win32'?'live_windows':'live_linux',timestamp_ms:now(),process_streams:[{health:'ready',nodes:[],edges:[]}],session_feed:{health:'disabled',nodes:[]},module_catalog:[{id:'codex',enabled:true,kind:'builtin'}],diagnostic_log:log.preview()};}}));
const app=await startGraphServer(provider);
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'graph-diagnostic-browser-'));
const exe=process.env.CLI_GRAPH_TEST_BROWSER||(process.platform==='win32'?path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft','Edge','Application','msedge.exe'):'/usr/bin/chromium');
let child,ws;
try{
 child=spawn(exe,['--headless=new',...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'--disable-gpu','--disable-background-networking','--no-first-run','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
 const file=path.join(profile,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(file);i++)await sleep(100);
 const port=Number(fs.readFileSync(file,'utf8').split(/\r?\n/)[0]);assert.ok(port>0&&port<65536);
 const pages=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
 await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
 let n=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
 const cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++n;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>{const r=await cmd('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
 const wait=async expr=>{for(let i=0;i<100;i++){if(await ev(expr))return;await sleep(100);}throw Error('DOM condition not met: '+expr);};
 const set=(id,value)=>ev("(()=>{const e=document.getElementById("+JSON.stringify(id)+");e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('change'));})()");
 await cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await cmd('Page.navigate',{url:app.url});

 await wait("document.querySelectorAll('#diagnosticList .diagnostic-row').length===3");
 await ev("document.querySelector('[data-page=diagnostics]').click()");
 assert.equal(await ev("!document.querySelector('#page-diagnostics').hidden"),true);
 await ev("document.querySelector('#diagnosticsDetails').open=true;document.querySelector('#diagnosticFilterDetails').open=true");
 await set('diagTime','3600000');await wait("document.querySelectorAll('#diagnosticList .diagnostic-row').length===2");
 await set('diagLevel','error');await set('diagModule','minimax-code');await set('diagProject',key);await set('diagTask',task);
 await wait("document.querySelectorAll('#diagnosticList .diagnostic-row').length===1");
 assert.equal(await ev("document.querySelector('#diagnosticList').textContent.includes('ABI 127') && document.querySelector('#diagnosticList').textContent.includes('137')"),true);
 await ev("window.confirm=()=>false;document.querySelector('#clearDiagnostic').click()");assert.equal(log.preview().entries.length,3);
 await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});await wait("innerWidth===390");
 assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
 await ev("window.confirm=()=>true;document.querySelector('#clearDiagnostic').click()");
 await wait("document.querySelector('#diagActionStatus').textContent.includes('已清空')");
 assert.equal(log.preview().entries.length,0);await wait("document.querySelector('#exportDiagnostic').disabled");
 assert.equal(provider.snapshot().monitor_control.running,true);
 console.log(JSON.stringify({actual_browser:true,source_level_time_exact_project_task_filters:true,abi_explanation:true,decline_does_not_clear:true,explicit_clear:true,still_running:true,narrow_no_overflow:true,model_calls:0}));
}finally{ws?.close();if(child&&child.exitCode===null){const done=once(child,'close');child.kill();await done;}await app.stop();try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});}catch{}}


