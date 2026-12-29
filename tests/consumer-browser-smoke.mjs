// Actual browser consumer UX smoke, synthetic catalog/installer only.
import {startGraphServer} from '../graph/local-http.mjs';
import {ConsumerSetup} from '../modules/consumer-setup.mjs';import {readOnlyCliCatalog} from '../modules/cli-help.mjs';
import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),home=fs.mkdtempSync(path.join(os.tmpdir(),'graph-consumer-proof-'));
let starts=0,worker=null,lookups=0,compatible=false;
const catalog=()=>{const c=readOnlyCliCatalog({pathValue:''});return {...c,clis:c.clis.map(e=>({...e,launcher_status:e.id==='codex'?'launcher_found_version_unverified':e.launcher_status}))};};
const integrity='sha512-'+Buffer.alloc(64,7).toString('base64'),doc={name:'@deepseek-ai/dsh',version:'0.4.0-rc.1',dist:{integrity,tarball:'https://registry.npmjs.org/@deepseek-ai/dsh/-/dsh-0.4.0-rc.1.tgz'}};
const consumer=new ConsumerSetup(home,{catalog,fetchFn:async()=>{lookups++;return new Response(JSON.stringify(doc));},preflight:async()=>({compatible,disk_ok:compatible,engine_ok:compatible,os_ok:true,arch_ok:true,node_version:compatible?'v24.24.0':'v18.19.1',engine_range:'>=24'}),onStart:()=>starts++,workerFactory:opts=>(worker=opts,{})});
const provider={start(){},stop(){},snapshot(){return {mode:process.platform==='win32'?'live_windows':'live_linux',timestamp_ms:Date.now(),process_streams:[{health:starts?'ready':'unavailable',nodes:[],edges:[]}],session_feed:{health:'disabled',nodes:[]},module_catalog:[{id:'codex',enabled:true,kind:'builtin'}],cli_help:catalog()};}};
const app=await startGraphServer(provider,{consumerSetup:consumer});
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



 await wait("document.querySelector('#consumerWelcome')?.open===true");
 assert.equal(starts,0);assert.equal(lookups,0);assert.equal(worker,null);
 assert.equal(await ev("!document.querySelector('#consumerWelcomeDetails').open && document.querySelectorAll('#consumerWelcomeDetails .welcome-feature').length===3"),true);
 assert.equal(await ev("document.activeElement.id==='consumerStart'"),true);
 await ev("document.querySelector('#consumerWelcomeDetails summary').focus()");
 assert.equal(await ev("document.activeElement.tagName==='SUMMARY'"),true);
 await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',text:' ',windowsVirtualKeyCode:32});await cmd('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
 await wait("document.querySelector('#consumerWelcomeDetails').open");
 assert.equal(starts,0);assert.equal(lookups,0);assert.equal(worker,null);
 await ev("document.querySelector('#consumerWelcomeDetails summary').click()");
 await wait("!document.querySelector('#consumerWelcomeDetails').open");
 await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:750,deviceScaleFactor:1,mobile:true});await wait("innerWidth===390");
 assert.equal(await ev("document.querySelector('#consumerWelcome').scrollWidth===document.querySelector('#consumerWelcome').clientWidth && document.querySelector('#consumerWelcome').scrollHeight===document.querySelector('#consumerWelcome').clientHeight"),true);
 await cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await wait("innerWidth===1280");
 await ev("document.querySelector('#consumerStart').focus()");
 fs.mkdirSync('build',{recursive:true});await cmd('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('build/consumer-welcome.png',Buffer.from(r.data,'base64')));
 const reduced=process.env.CLI_GRAPH_TEST_REDUCED_MOTION==='1';
 await cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]});
 await ev("document.querySelector('#consumerStart').click()");
 if(!reduced){
  await wait("document.querySelector('#consumerWelcome').classList.contains('launching') && !document.querySelector('#consumerLaunchAnimation').hidden");
  assert.equal(await ev("document.querySelector('#consumerLaunchAnimation .mark-node-three')!==null && getComputedStyle(document.querySelector('#consumerLaunchAnimation .mark-cursor')).animationIterationCount.includes('2')"),true);
  assert.equal(starts,1);assert.equal(await ev("document.body.classList.contains('consumer-welcome-open')"),true);
  await sleep(720);await cmd('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('build/consumer-launch-animation.png',Buffer.from(r.data,'base64')));
 }

 await wait("!document.querySelector('#consumerWelcome').open && document.querySelectorAll('.consumer-tool-card').length===4");
 assert.equal(starts,1);assert.equal(lookups,0);assert.equal(await ev("document.querySelector('#consumerLaunchAnimation').hidden && !document.querySelector('#consumerWelcome').classList.contains('launching')"),true);await wait("document.querySelector('#connection')?.textContent==='正常'");
 assert.equal(await ev("document.querySelectorAll('.consumer-tool-card.missing').length===3 && document.querySelectorAll('.node-group').length===0"),true);
 assert.equal(await ev("document.querySelector('#graphScroll').getBoundingClientRect().top<150 && document.querySelector('#graphScroll').getBoundingClientRect().width>1200 && document.querySelector('#usageTotal').getBoundingClientRect().bottom<=innerHeight"),true);
 assert.equal(await ev("!document.querySelector('#metricDetails').open && [...document.querySelectorAll('.consumer-tool-detail')].every(d=>!d.open)"),true);
 assert.equal(await ev("document.querySelector('#consumerToolCards').hidden && document.querySelector('#consumerToolsToggle').textContent.includes('3') && !document.querySelector('.workbench-sidebar')"),true);
 await cmd('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('build/consumer-workbench.png',Buffer.from(r.data,'base64')));
 await ev("document.querySelector('#consumerToolsToggle').click()");
 assert.equal(await ev("[...document.querySelectorAll('.consumer-install-button')].every(b=>b.getBoundingClientRect().width>0)"),true);
 await cmd('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('build/consumer-install-panel.png',Buffer.from(r.data,'base64')));
 await ev("window.confirm=()=>{throw Error('incompatible must not request approval')};document.querySelectorAll('.consumer-install-button')[0].click()");
 await wait("document.querySelector('#consumerSetupStatus').textContent.includes('Node 版本不符合') && document.querySelector('#consumerSetupStatus').textContent.includes('磁盘空间')");
 assert.equal(worker,null);assert.equal(await ev("!document.querySelector('#consumerHelpActions').hidden && document.querySelector('#consumerHelpActions a').href.startsWith('https://')"),true);
 await ev("document.querySelector('#consumerToolsToggle').click()");assert.equal(await ev("document.querySelector('#consumerToolCards').hidden && !document.querySelector('#consumerHelpActions').hidden"),true);
 compatible=true;
 await ev("window.confirm=()=>false;document.querySelector('#consumerHelpActions button').click()");

 await wait("document.querySelector('#consumerSetupStatus').textContent.includes('已取消')");
 assert.equal(worker,null);assert.ok(lookups>0);
 await ev("document.querySelector('#consumerToolsToggle').click()");
 await ev("window.confirm=()=>true;document.querySelectorAll('.consumer-install-button')[0].click()");
 await wait("document.querySelector('#consumerSetupStatus').textContent.includes('安装已开始')");
 assert.ok(worker);assert.equal(worker.id,'dsh');assert.equal(worker.version,'0.4.0-rc.1');assert.equal(worker.integrity,integrity);
 worker.onMessage({state:'downloading'});await wait("document.querySelector('#consumerSetupStatus').textContent.includes('下载官方安装包')");
 worker.onMessage({state:'installed_not_executed'});worker.onDone(null);await wait("document.querySelector('#consumerSetupStatus').textContent.includes('安装完成')");
 await ev("document.querySelector('#consumerToolsToggle').click()");assert.equal(await ev("document.querySelector('#consumerToolCards').hidden"),true);
 await ev("document.querySelector('#consumerToolsToggle').click()");
 await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});await wait("innerWidth===390");
 assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
 console.log(JSON.stringify({actual_browser:true,launch_animation:!reduced,reduced_motion:reduced,welcome_before_observation:true,welcome_details_default_collapsed:true,keyboard_expansion:true,welcome_narrow_no_overflow:true,graph_first_viewport:true,compact_install_on_demand:true,canvas_without_sidebar:true,missing_cards_not_fake_nodes:true,incompatible_explanation_and_recheck:true,declined_no_install:true,confirmed_fixed_worker:true,progress:true,narrow_no_overflow:true,model_calls:0,real_vendor_install:false}));
}finally{ws?.close();if(child&&child.exitCode===null){const done=once(child,'close');child.kill();await done;}await app.stop();fs.rmSync(home,{recursive:true,force:true});try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});}catch{}}


