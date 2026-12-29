// Browser smoke: synthetic metadata, explicitly isolated history directory.
// No user sessions, model calls, operating system notification or real downloads.
import {startGraphServer} from '../graph/local-http.mjs';
import {PausableProvider} from '../collector/pausable-provider.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
import {summarizeUsageSnapshot} from '../telemetry/usage-snapshot.mjs';
import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),key=n=>n.toString(16).padStart(64,'0'),now=Date.now(),home=fs.mkdtempSync(path.join(os.tmpdir(),'graph-archive-proof-')),base=path.join(home,'data');
const log=new DiagnosticLog();log.add('module_abi_mismatch',{time_ms:now-1000,module_id:'minimax-code',expected_abi:127,actual_abi:137});
const task={evidence_class:'runtime_metadata',connection_state:'current',capable_modules:['codex'],tasks:[],timeline:[{harness:'codex',session_key:key(1),task_key:key(2),event_key:key(3),kind:'started',occurred_at_ms:now-1000,source_order:1}],project_bindings:[],session_links:[],truncated:false};
const usage=summarizeUsageSnapshot([{harness:'codex',response_key:key(5),session_key:key(1),model_key:key(6),end_ms:now-1000,input:100,output:50,cache_read:20,cache_write:null,reasoning:null}],['codex'],false,{observedAtMs:now});
const provider=new PausableProvider(()=>({start(){},stop(){},clearDiagnostics(){log.clear();},snapshot(){return {mode:process.platform==='win32'?'live_windows':'live_linux',timestamp_ms:Date.now(),process_streams:[{health:'ready',nodes:[],edges:[]}],session_feed:{health:'disabled',nodes:[]},module_catalog:[{id:'codex',enabled:true,kind:'builtin'}],task_observation:task,usage_summary:usage,diagnostic_log:log.preview()};}}));
const app=await startGraphServer(provider,{historyDirectory:base});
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


 await wait("document.querySelector('#mode')?.textContent.includes('实时') && document.getElementById('archiveStatus')?.textContent.includes('内存')");
 await ev("document.querySelector('[data-page=tasks]').click()");
 assert.equal(await ev("!document.querySelector('#page-tasks').hidden"),true);
 assert.equal(fs.existsSync(base),false);
 await ev("document.querySelector('#historyDetails').open=true;document.querySelector('#archiveRefresh').click()");
 await wait("document.querySelectorAll('#archiveRows .diagnostic-row').length===2");
 assert.equal(fs.existsSync(base),false);
 await ev("window.confirm=()=>false;document.querySelector('#archiveEnable').click()");
 assert.equal(fs.existsSync(base),false);
 await ev("window.confirm=()=>true;document.querySelector('#archiveEnable').click()");
 await wait("document.querySelector('#archiveStatus').textContent.includes('7 天')");
 await wait("document.querySelector('#archiveMessage').textContent.includes('3000')");
 assert.equal(fs.existsSync(path.join(base,'anonymous-history','records.json')),true);
 log.add('module_abi_mismatch',{time_ms:Date.now()+0,module_id:'minimax-code',expected_abi:127,actual_abi:137,project_key:key(9)});
 await sleep(2300);await ev("document.querySelector('#archiveRefresh').click()");
 await set('archiveSource','diagnostic');await wait("document.querySelectorAll('#archiveRows .diagnostic-row').length===1");
 assert.equal(await ev("document.querySelector('#archiveRows').textContent.includes('ABI 127')"),true);
 // Inspect the exact generated blob with a test double; do not save a browser download.
 await ev("window.__archiveBlob=null;let archiveCreate=URL.createObjectURL;URL.createObjectURL=b=>{b.text().then(x=>window.__archiveBlob=x);return archiveCreate(b)};HTMLAnchorElement.prototype.click=function(){};document.querySelector('#archiveExport').click()");
 await wait("window.__archiveBlob!==null");
 assert.equal(await ev("JSON.parse(window.__archiveBlob).records.length===1&&JSON.parse(window.__archiveBlob).historical_only===true"),true);
 await ev("document.querySelector('[data-page=sessions]').click();document.querySelector('#usageDetails').open=true");await set('usageGroup','time');
 await wait("document.querySelector('#usageDetailRows').textContent.includes('最近 1 小时')");
 assert.equal(await ev("document.querySelector('#usageDetailRows').textContent.includes('150 Token')"),true);
 await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});await wait("innerWidth===390");
 assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
 await ev("document.querySelector('[data-page=tasks]').click();document.querySelector('#archiveClear').click()");
 await wait("document.querySelector('#archiveMessage').textContent.includes('已清空')");
 assert.equal(JSON.parse(fs.readFileSync(path.join(base,'anonymous-history','records.json'),'utf8')).records.length,0);
 await ev("document.querySelector('#archiveDisable').click()");
 await wait("document.querySelector('#archiveStatus').textContent.includes('内存')");
 assert.equal(provider.snapshot().monitor_control.running,true);
 console.log(JSON.stringify({browser:true,default_disk_free:true,decline_no_save:true,opt_in_retention:true,history_filter:true,export_blob:true,usage_time_window:true,clear:true,disable:true,narrow_no_overflow:true,model_calls:0}));
}finally{ws?.close();if(child&&child.exitCode===null){const done=once(child,'close');child.kill();await done;}await app.stop();fs.rmSync(home,{recursive:true,force:true});try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});}catch{}}


