// Real browser, offline synthetic demo only. No model calls, local session reads or external requests.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {startGraphServer} from '../graph/local-http.mjs';
const app=await startGraphServer({start(){},stop(){},snapshot(){return {mode:'test_fixture'};}});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'cli-minimal-ui-'));
const executable=process.env.CLI_GRAPH_TEST_BROWSER||(process.platform==='win32'?path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft','Edge','Application','msedge.exe'):'/usr/bin/chromium');
const proc=spawn(executable,['--headless=new',...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'--disable-gpu','--disable-background-networking','--no-first-run','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
let ws;const output='build/ui-review';fs.mkdirSync(output,{recursive:true});
try{
 const file=path.join(profile,'DevToolsActivePort');
 for(let i=0;i<120&&!fs.existsSync(file);i++)await sleep(100);
 const port=Number(fs.readFileSync(file,'utf8').split(/\r?\n/)[0]);
 const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
 await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
 let seq=0;const pending=new Map();let externalRequests=0,apiRequests=0;
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Network.requestWillBeSent'){const url=m.params.request.url;if(url.startsWith(app.origin+'/api/'))apiRequests++;if(/^https?:/.test(url)&&!url.startsWith(app.origin+'/'))externalRequests++;}});
 const cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>{const r=await cmd('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
 const wait=async expr=>{for(let i=0;i<80;i++){try{if(await ev(expr))return;}catch{}await sleep(100);}throw Error('DOM condition not met: '+expr);};
 const screenshot=async name=>{const r=await cmd('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(r.data,'base64'));};
 const setSize=(width,height)=>cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
 const pages=['overview','tasks','projects','sessions','tools','diagnostics'];
 await cmd('Network.enable');await setSize(1440,900);await cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
 await cmd('Page.navigate',{url:app.origin+'/#demo'});await wait("document.querySelectorAll('#graph .node-group').length===5");
 const results=[];
 for(const lang of ['zh-CN','en']){
  if(lang==='en'){await ev("document.querySelector('.top [data-language-toggle]').click()");await wait("document.documentElement.lang==='en' && document.querySelectorAll('#graph .node-group').length===5");}
  for(const theme of ['light','dark']){
   if(await ev('document.documentElement.dataset.theme')!==theme)await ev("document.querySelector('#themeToggle').click()");
   for(const size of [1440,390]){
    await setSize(size,900);await wait('innerWidth==='+size);let width=null;
    for(const page of pages){
     await ev("document.querySelector('[data-page="+page+"]').click()");await ev('window.scrollTo(0,0)');await sleep(80);
     const metrics=await ev(`(()=>{const p=document.querySelector('#page-${page}'),r=p.getBoundingClientRect(),visible=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
     const primary=getComputedStyle(document.documentElement).getPropertyValue('--primary-bg').trim();const ref=document.createElement('i');ref.style.color=primary;document.body.append(ref);const color=getComputedStyle(ref).color;ref.remove();
     return {visible:!p.hidden,width:r.width,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,primary:[...p.querySelectorAll('button')].filter(e=>visible(e)&&getComputedStyle(e).backgroundColor===color).length,decorative:[...p.querySelectorAll('.eyebrow,.section-kicker,.layout-badge,.privacy-dot,.node-dot,.vendor i')].filter(visible).length,dot:getComputedStyle(document.querySelector('#mode'),'::before').content,scroll: getComputedStyle(document.querySelector('#graphScroll')).scrollbarColor}})()`);
     if(metrics.overflow>0){console.log(await ev("JSON.stringify([...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>document.documentElement.clientWidth+2&&e.getClientRects().length).map(e=>[e.tagName,e.id,e.className?.baseVal??e.className,e.getBoundingClientRect().right,e.getBoundingClientRect().width]).slice(0,45))"));await screenshot('overflow-'+page);}
     assert.equal(metrics.visible,true);assert.equal(metrics.overflow,0,`${lang} ${theme} ${size} ${page} horizontal overflow`);
     if(width===null)width=metrics.width;assert.ok(Math.abs(metrics.width-width)<=1,`${page} width ${metrics.width} differs from ${width}`);
     assert.ok(metrics.primary<=1,`${page}: ${metrics.primary} primary buttons`);assert.equal(metrics.decorative,0);assert.equal(metrics.dot,'none');
     assert.notEqual(metrics.scroll,'auto');results.push({lang,theme,size,page,...metrics});
     if(lang==='zh-CN'&&size===1440)await screenshot(theme+'-'+page);
     if(lang==='en'&&theme==='light'&&size===390)await screenshot('mobile-'+page);
     if(page==='diagnostics'){
      const row=await ev("(()=>{const r=document.querySelector('#diagnosticList .diagnostic-row');if(!r)return null;const b=r.getBoundingClientRect();return {x:b.left+12,y:b.top+10,time:r.querySelector('.log-time').textContent,bg:getComputedStyle(r).backgroundColor}})()");
      assert.ok(row);assert.match(row.time,/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      await cmd('Input.dispatchMouseEvent',{type:'mouseMoved',x:row.x,y:row.y});await sleep(120);
      const hovered=await ev("getComputedStyle(document.querySelector('#diagnosticList .diagnostic-row')).backgroundColor");
      assert.notEqual(hovered,row.bg,'whole row hover');await cmd('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
     }
    }
   }
  }
 }
 assert.equal(externalRequests,0);assert.equal(apiRequests,0);
 fs.writeFileSync(path.join(output,'minimal-check.json'),JSON.stringify({results,externalRequests,apiRequests},null,2));
 console.log(JSON.stringify({screens:results.length,localeWidthTheme:true,wholeRowHover:true,singlePrimary:true,noDecorativeStatus:true,noModelCalls:true,externalRequests,apiRequests}));
}finally{ws?.close();proc.kill();await app.stop();if(proc.exitCode===null)await Promise.race([new Promise(r=>proc.once('exit',r)),sleep(3000)]);try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});}catch{}}
