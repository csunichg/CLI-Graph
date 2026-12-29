
import {startGraphServer} from '../graph/local-http.mjs';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import os from 'node:os';
import net from 'node:net';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const n=(pid,harness,role)=>({id:'n'+pid,harness,runtime_role:role,status:'observed',first_seen_ms:pid,last_seen_ms:Date.now(),process:{pid,start_time_us:pid*100}});
const nodes=[n(1,'codex','codex_native'),n(2,'kimi-code'),n(3,'minimax-code'),...Array.from({length:16},(_,i)=>n(i+4,'codex','codex_exec'))];
const e=(from,to,extra={})=>({id:from+'-'+to,from,to,kind:'process_ancestry',confidence:'confirmed',status:'observed',first_seen_ms:Date.now(),last_seen_ms:Date.now(),os_path:[to,from],evidence_refs:['fixture:1','fixture:2'],...extra});
let mode='live_windows',many=true,fresh=true;
const app=await startGraphServer({start(){},stop(){},snapshot(){const now=Date.now();return {mode,evidence_class:'synthetic',timestamp_ms:now,process_streams:[{health:'ready',context:{source:'agentspeed-windows-p0'},nodes:many?nodes:nodes.slice(0,3),edges:[e('n1','n2',{first_seen_ms:now-(fresh?100:6000)}),e('n1','n3',{first_seen_ms:now-6000})]}],session_feed:{health:'disabled',nodes:[]}};}});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'graph-layout-test-'));
const executable=process.env.CLI_GRAPH_TEST_BROWSER||(process.platform==='win32'?path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft','Edge','Application','msedge.exe'):'/usr/bin/chromium');
const reservation=net.createServer();const port=await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',()=>resolve(reservation.address().port));});await new Promise(r=>reservation.close(r));
const proc=spawn(executable,['--headless',...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'--disable-gpu','--disable-background-networking','--no-first-run','--disable-extensions','--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
let ws;
try{
 let pages;for(let i=0;i<150;i++){try{pages=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(500)})).json();if(pages.some(x=>x.type==='page'))break;}catch{}await sleep(100);}assert.ok(pages?.some(x=>x.type==='page'));ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
 await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
 let seq=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
 const cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evalJS=async expression=>(await cmd('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 const wait=async expr=>{for(let i=0;i<60;i++){if(await evalJS(expr))return;await sleep(100);}throw Error('DOM condition not met: '+expr);};
 await cmd('Emulation.setDeviceMetricsOverride',{width:1440,height:1080,deviceScaleFactor:1,mobile:false});
 await cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
 await cmd('Page.navigate',{url:app.url});await wait("document.querySelectorAll('.node-group').length===19");
 assert.equal(await evalJS("['recentDetails','graphLegendDetails','sidebarHealthDetails','metricDetails','sidebarToolDetails','graphViewDetails','inspectorDetails','sourceDetails','taskTimelineDetails','receiptEventDetails','usageExplanation','diagnosticFilterDetails','notifySettings','historyDetails'].every(id=>!document.getElementById(id).open)"),true);
 assert.equal(await evalJS("!document.querySelector('.workbench-sidebar') && document.querySelector('#graphScroll').getBoundingClientRect().width>1300 && document.querySelector('#notice').getBoundingClientRect().height>0"),true);
 assert.equal(await evalJS(`(()=>{const rail=document.querySelector('.activity-rail'),r=rail.getBoundingClientRect(),g=document.querySelector('#graphScroll').getBoundingClientRect(),status=document.querySelector('.graph-page-top').getBoundingClientRect();return r.width===48&&r.top<=42&&g.left>=r.right&&status.bottom<=innerHeight&&document.documentElement.scrollHeight===document.documentElement.clientHeight&&[...rail.querySelectorAll('button')].every(b=>b.title&&b.getAttribute('aria-label'))})()`),true);

 let metrics=await evalJS("(()=>{const c=document.querySelector('#graphScroll'),g=document.querySelector('#graph'),r=g.querySelector('.node-box').getBoundingClientRect();return {client:c.clientWidth,scroll:c.scrollWidth,cardWidth:r.width,view:g.getAttribute('viewBox'),body:document.documentElement.scrollWidth,inner:innerWidth,documentClient:document.documentElement.clientWidth}})()");
 assert.ok(metrics.scroll>metrics.client);assert.equal(metrics.cardWidth,225);assert.equal(metrics.body,metrics.documentClient);
 assert.equal(await evalJS("document.querySelectorAll('.edge-flow').length"),1);
 assert.equal(await evalJS("document.querySelectorAll('.graph-edge[data-route=routed]').length===2 && getComputedStyle(document.querySelector('.edge-flow')).animationName==='none'"),true);
 const wheel=await evalJS("(()=>{const g=document.querySelector('#graph'),before=g.getAttribute('viewBox'),e=new WheelEvent('wheel',{deltaY:200,cancelable:true,bubbles:true});g.dispatchEvent(e);return {cancelled:e.defaultPrevented,same:before===g.getAttribute('viewBox')}})()");
 assert.deepEqual(wheel,{cancelled:false,same:true});
 await evalJS("document.querySelector('#graphScroll').scrollLeft=230;window.__focusNode=document.querySelector('.node-group');window.__focusNode.focus({preventScroll:true})");await sleep(1400);assert.equal(await evalJS("document.querySelector('#graphScroll').scrollLeft"),230);assert.equal(await evalJS("window.__focusNode===document.querySelector('.node-group') && document.activeElement===window.__focusNode"),true);
 for(const page of ['tasks','sessions','tools','diagnostics']){
  await evalJS("document.querySelector('[data-page="+page+"]').click()");
  assert.equal(await evalJS("!document.querySelector('#page-"+page+"').hidden && document.querySelectorAll('[data-workbench-page]:not([hidden])').length===1"),true);
  assert.equal(await evalJS("document.querySelector('[data-page="+page+"]').getAttribute('aria-current')==='page'"),true);
 }
 await evalJS("document.querySelector('[data-page=overview]').click()");
 await wait("document.querySelector('#graphScroll').scrollLeft===230");

 await evalJS("document.querySelector('.node-group').dispatchEvent(new MouseEvent('click',{bubbles:true}))");assert.ok(await evalJS("document.querySelector('#inspectorDetails').open && !!document.querySelector('#detail dl')"));
 await evalJS("document.querySelector('[data-key=\"node:n1\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))");await wait("!!document.querySelector('#toggleSelectedSubtree')");await evalJS("document.querySelector('#toggleSelectedSubtree').click()");await wait("document.querySelectorAll('.node-group').length===17");assert.equal(await evalJS("document.querySelectorAll('.graph-edge').length"),0);assert.equal(await evalJS("document.querySelector('[data-key=\"node:n1\"]').getAttribute('aria-label').includes('已折叠后代：2')"),true);
 await evalJS("document.querySelector('#toggleSelectedSubtree').click()");await wait("document.querySelectorAll('.node-group').length===19");assert.equal(await evalJS("document.querySelectorAll('.graph-edge').length"),2);
 await evalJS("document.querySelector('#inspectorDetails').open=false");await evalJS("document.querySelector('#groupProcesses').click()");await wait("!document.querySelector('#processGroupOverview').hidden && document.querySelector('#graph').hasAttribute('hidden')");assert.equal(await evalJS("document.querySelectorAll('.process-group-card').length"),3);
 await evalJS("document.querySelector('.process-group-card button[data-group=codex]').click()");await wait("document.querySelector('#processGroupOverview').hidden && document.querySelectorAll('.node-group').length===17");await evAll();
 async function evAll(){await evalJS("document.querySelector('#selectAllTools').click()");await wait("document.querySelectorAll('.node-group').length===19");}
 await evalJS("document.querySelector('#focusGraph').click()");await wait("document.body.classList.contains('graph-focus') && !document.querySelector('#exitGraphFocus').hidden");assert.equal(await evalJS("getComputedStyle(document.querySelector('#page-overview')).position"),'fixed');await evalJS("document.querySelector('#graphZoom').value='1.25';document.querySelector('#graphZoom').dispatchEvent(new Event('change'))");await wait("Math.round(document.querySelector('.node-box').getBoundingClientRect().width)===281");await evalJS("document.querySelector('#graphZoom').value='1';document.querySelector('#graphZoom').dispatchEvent(new Event('change'))");await wait("document.querySelector('.node-box').getBoundingClientRect().width===225");await evalJS("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");await wait("!document.body.classList.contains('graph-focus')");await evalJS("document.querySelector('#graphPan').checked=true;document.querySelector('#graphPan').dispatchEvent(new Event('change'));document.querySelector('#graphScroll').scrollLeft=0");const drag=await evalJS("(()=>{const c=document.querySelector('#graphScroll').getBoundingClientRect();return {x:c.left+250,y:c.top+15}})()");await cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,x:drag.x,y:drag.y});await cmd('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:drag.x-80,y:drag.y});await cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,x:drag.x-80,y:drag.y});await wait("document.querySelector('#graphScroll').scrollLeft>0");await evalJS("document.querySelector('#graphPan').checked=false;document.querySelector('#graphPan').dispatchEvent(new Event('change'))");

 await evalJS("document.querySelector('#themeToggle').click()");assert.equal(await evalJS('document.documentElement.dataset.theme'),'dark');
 fresh=false;await wait("document.querySelectorAll('.edge-flow').length===0");
 mode='replay_capture';fresh=true;await wait("document.querySelector('#mode').textContent.includes('回放')");assert.equal(await evalJS("document.querySelectorAll('.edge-flow').length"),0);
 many=false;await wait("document.querySelectorAll('.node-group').length===3");
 await wait("document.querySelector('#graphScroll').scrollWidth===document.querySelector('#graphScroll').clientWidth");
 await evalJS("document.querySelector('#themeToggle').click()");
 await sleep(240);await cmd('Page.captureScreenshot',{format:'png'}).then(r=>(fs.mkdirSync('build',{recursive:true}),fs.writeFileSync('build/layout-preview.png',Buffer.from(r.data,'base64'))));
 await evalJS("document.querySelector('#themeToggle').click()");
 await sleep(240);await cmd('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('build/layout-preview-dark.png',Buffer.from(r.data,'base64')));
 await evalJS("document.querySelector('#themeToggle').click()");

 await evalJS("document.querySelector('#inspectorDetails').open=false");
 await wait("document.querySelector('#graphScroll').getBoundingClientRect().width>1100");
 await sleep(240);await evalJS("document.activeElement.blur()");await cmd('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('build/layout-graph-first.png',Buffer.from(r.data,'base64')));
 await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
 await wait("innerWidth===390 && document.querySelector('#graphScroll').scrollWidth>document.querySelector('#graphScroll').clientWidth");
 assert.equal(await evalJS('document.documentElement.scrollWidth===document.documentElement.clientWidth'),true);
 assert.equal(await evalJS("document.querySelector('.node-box').getBoundingClientRect().width"),225);
 await sleep(240);await cmd('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('build/layout-preview-mobile.png',Buffer.from(r.data,'base64')));
 for(const page of ['tasks','sessions','tools','diagnostics']){await evalJS("document.querySelector('[data-page="+page+"]').click()");assert.equal(await evalJS('document.documentElement.scrollWidth===document.documentElement.clientWidth'),true);}
 console.log(JSON.stringify({optional_zoom_pan:true,explicit_subtree_collapse:true,tool_overview_drilldown:true,graph_focus_escape:true,desktopOverflow:metrics,normalWheel:wheel,scrollPersists:true,newRelationStaticHighlight:true,obstacleRouted:true,replayNoFlow:true,compactAutoFit:true,narrowNativeScroll:true,evidenceClick:true,fullCanvas:true,compactActivityRail:true,visibleStatusBar:true,defaultProgressiveDisclosure:true,theme:true}));
}finally{ws?.close();proc.kill();await app.stop();if(proc.exitCode===null)await Promise.race([new Promise(r=>proc.once('exit',r)),sleep(3000)]);try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}catch{console.warn('Temporary browser profile cleanup deferred');}}

