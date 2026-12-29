// Actual browser DOM/event test. Synthetic runtime metadata is used only in
// this test; Notification is a test double, so no operating-system notices or
// personal browser permissions are changed.
import {startGraphServer} from '../graph/local-http.mjs';import {PausableProvider} from '../collector/pausable-provider.mjs';import {createReceiptClient} from '../scripts/receipt-client.mjs';
import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),key=n=>n.toString(16).padStart(64,'0'),now=()=>Date.now();
const items=[{harness:'codex',session_key:key(1),task_key:key(2),project_keys:[key(9)],project_scope:'current_session_workspace',state:'running',last_ms:now(),freshness:'recent_record'},{harness:'dsh',session_key:key(3),task_key:key(4),project_keys:[key(8)],project_scope:'current_session_workspace',state:'running',last_ms:now(),freshness:'recent_record'}];
let seq=10;const timeline=[],event=(t,kind)=>({...{harness:t.harness,session_key:t.session_key,task_key:t.task_key},event_key:key(++seq),kind,occurred_at_ms:now()});
const provider=new PausableProvider(()=>({start(){},stop(){},snapshot(){return {mode:process.platform==='win32'?'live_windows':'live_linux',timestamp_ms:now(),process_streams:[{health:'ready',nodes:[],edges:[]}],session_feed:{health:'ready',nodes:[]},module_catalog:[{id:'codex',enabled:true,kind:'builtin'},{id:'dsh',enabled:true,kind:'dlc'}],task_observation:{evidence_class:'runtime_metadata',connection_state:'current',capable_modules:['codex','dsh'],tasks:items,timeline,project_bindings:[{harness:'codex',session_key:key(1),project_key:key(9)},{harness:'dsh',session_key:key(3),project_key:key(8)}],truncated:false,session_links:[]}};}}));
const app=await startGraphServer(provider,{receiptActors:['codex','dsh']});const client=createReceiptClient({origin:app.origin,capability:app.receiptToken,from:'codex',to:'dsh'});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'graph-notification-browser-'));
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
 await wait("document.querySelectorAll('.task-card').length===2");
 await ev("document.querySelector('[data-page=tasks]').click()");
 assert.equal(await ev("!document.querySelector('#page-tasks').hidden"),true);
 await ev("window.__notices=[];Object.defineProperty(window,'Notification',{configurable:true,writable:true,value:class {static permission='granted';static async requestPermission(){return 'granted'}constructor(title,options){this.title=title;this.body=options.body;this.closed=false;window.__notices.push(this)}close(){this.closed=true}}});true;");
 await ev("document.getElementById('notifySettings').open=true");
 await set('notifyModule','dsh');await set('notifyProject',key(8));await set('notifyTask','runtime:dsh:'+key(3)+':'+key(4));
 timeline.push(event(items[1],'completed')); // pre-enable history must not notify.
 await ev("document.getElementById('notifyToggle').click()");
 await wait("document.getElementById('notifyToggle').textContent.includes('开启')");await sleep(1200);
 assert.equal(await ev('window.__notices.length'),0);
 timeline.push(event(items[0],'completed'),event(items[1],'waiting_approval'));
 await wait("window.__notices.length===1");
 assert.equal(await ev("window.__notices[0].body.includes('DSH') && !window.__notices[0].body.includes('Codex')"),true);
 await ev("document.querySelector('[data-page=overview]').click();window.__notices[0].onclick()");assert.equal(await ev("!document.querySelector('#page-tasks').hidden"),true);
 await wait("document.querySelector('.task-card.selected')?.dataset.taskRef==="+JSON.stringify('runtime:dsh:'+key(3)+':'+key(4)));
 assert.equal(await ev("document.querySelector('#taskTimeline').textContent.includes('等待审批')"),true);
 // Quiet suppression is not replayed on unmute.
 await ev("document.getElementById('notifyQuiet').click()");timeline.push(event(items[1],'failed'));await sleep(1400);
 assert.equal(await ev('window.__notices.length'),1);
 await ev("document.getElementById('notifyQuiet').click()");await sleep(1200);assert.equal(await ev('window.__notices.length'),1);
 // Switch to the explicit receipt task; its unknown project must not match a runtime project.
 await set('notifyProject','all');await set('notifyTask','all');
 const dispatched=await client.report('dispatched','codex');await client.report('accepted','dsh');
 const receipt='receipt:'+dispatched.task_key;
 await wait("Array.from(document.querySelector('#notifyTask').options).some(o=>o.value==="+JSON.stringify(receipt)+")");
 await set('notifyTask',receipt);await sleep(1300);await client.report('waiting_approval','dsh');
 await wait("window.__notices.length===2");assert.equal(await ev("window.__notices[1].body.includes('编排器报告等待审批')"),true);
 await ev('window.__notices[1].onclick()');await wait("document.querySelector('.receipt-row.selected')?.dataset.taskRef==="+JSON.stringify(receipt));
 assert.equal(await ev("document.querySelector('#receiptEvents').textContent.includes('等待审批')"),true);
 await ev("document.getElementById('clearReceiptFilter').click()");assert.equal(await ev("document.querySelectorAll('.receipt-row.selected').length"),0);
 await ev("document.getElementById('notifyToggle').click()");await client.report('approved','codex');await client.report('started','dsh');await client.report('completed','dsh');await sleep(1400);assert.equal(await ev('window.__notices.length'),2);
 // Functional settings remain contained on a narrow screen.
 await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});await wait("innerWidth===390");
 assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
 console.log(JSON.stringify({actual_browser:true,notification_test_double:true,no_os_notice:true,scope_intersection:true,history_suppressed:true,task_click_evidence:true,muted_no_backlog:true,receipt_labeled_click:true,disabled_no_notice:true,narrow_no_overflow:true,model_calls:0}));
}finally{ws?.close();if(child&&child.exitCode===null){const done=once(child,'close');child.kill();await done;}await app.stop();try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});}catch{}}


