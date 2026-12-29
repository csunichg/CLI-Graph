import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const packagePath=path.resolve(process.argv[2]), output=path.resolve(process.argv[3]),duration=Number(process.argv[4]||86400);
assert.ok(process.platform==='linux'&&process.arch==='x64'&&Number.isInteger(duration)&&duration>=60&&duration<=86400);
assert.ok(!fs.existsSync(output)&&!fs.existsSync(output+'.tmp'),'choose an unused results file');
const original=path.join(packagePath,'core');
assert.ok(!fs.existsSync(path.join(original,'data')),'require a freshly extracted, reviewed package; never copy user data');
const list=fs.readFileSync(path.join(original,'SHA256SUMS.txt'),'utf8').trim().split('\n');
const expected=new Set(['SHA256SUMS.txt']);for(const line of list){const hit=line.match(/^([0-9a-f]{64})  ([A-Za-z0-9_.@+ /-]+)$/);assert.ok(hit,'invalid inventory');const [,digest,relative]=hit;assert.ok(!relative.startsWith('/')&&!relative.split('/').some(p=>!p||p==='.'||p==='..')&&!expected.has(relative));expected.add(relative);const file=path.join(original,relative);const st=fs.lstatSync(file);assert.ok(st.isFile()&&!st.isSymbolicLink()&&fs.realpathSync(file)===file);assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),digest);}
function walk(dir,rel=''){for(const d of fs.readdirSync(dir,{withFileTypes:true})){const sub=rel?rel+'/'+d.name:d.name;const full=path.join(dir,d.name);assert.ok(!d.isSymbolicLink());if(d.isDirectory()){assert.ok([...expected].some(n=>n.startsWith(sub+'/')));walk(full,sub);}else assert.ok(d.isFile()&&expected.has(sub));}}
walk(original);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'graph-package-soak-')),core=path.join(dir,'core'),home=path.join(dir,'home');fs.cpSync(path.join(packagePath,'core'),core,{recursive:true});fs.mkdirSync(home);
const env={HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,PATH:'',LANG:'C'};
const fixtureFile=path.join(dir,'node_modules/@openai/codex/bin/codex.js');fs.mkdirSync(path.dirname(fixtureFile),{recursive:true});fs.writeFileSync(fixtureFile,'setInterval(()=>{},1000);');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let child,fixture,stopping=false;
const started=performance.now(),startUtc=new Date().toISOString();let samples=0,minRss=Infinity,maxRss=0,latencyMax=0,totalLatency=0,misses=0,firstRss=null,steady=null,lastRss=null,priorCheck=performance.now(),maxGap=0,maxPayload=0;let exitError=null;
function save(state){const row={state,start_utc:startUtc,checked_utc:new Date().toISOString(),elapsed_s:Math.floor((performance.now()-started)/1000),requested_s:duration,samples,misses,core_rss_min_kib:minRss===Infinity?null:minRss,core_rss_max_kib:maxRss,first_rss_kib:firstRss,steady_baseline_rss_kib:steady,last_rss_kib:lastRss,max_poll_gap_ms:Math.round(maxGap),max_payload_bytes:maxPayload,max_latency_ms:Math.round(latencyMax),mean_latency_ms:samples?Math.round(totalLatency/samples*100)/100:null,model_calls:0,error:exitError};fs.writeFileSync(output+'.tmp',JSON.stringify(row,null,2)+'\n');fs.renameSync(output+'.tmp',output);}
try{
 fixture=spawn(process.execPath,[fixtureFile],{cwd:dir,env,stdio:'ignore'});
 child=spawn(process.execPath,['graph/core-server.mjs','--tray-control'],{cwd:core,env,stdio:['pipe','pipe','ignore']});
 const url=await new Promise((resolve,reject)=>{let s='';const t=setTimeout(()=>reject(Error('CORE_READY_TIMEOUT')),12000);child.stdout.on('data',b=>{s+=b;const m=s.match(/GRAPH_READY (http:\/\/[^\r\n]+)\r?\n/);if(m){clearTimeout(t);resolve(new URL(m[1]));}});child.once('close',c=>{clearTimeout(t);reject(Error('CORE_EXITED '+c));});});
 const headers={'X-Graph-Token':url.hash.slice(1),Origin:url.origin};
 process.on('SIGTERM',()=>{stopping=true;});process.on('SIGINT',()=>{stopping=true;});
 for(let i=0;i<duration&&!stopping&&(performance.now()-started)<duration*1000;i++){
  const t=performance.now();maxGap=Math.max(maxGap,t-priorCheck);priorCheck=t;if(i>0&&maxGap>15000){stopping=true;exitError='POLL_GAP_OVER_15_SECONDS';break;}
  const r=await fetch(url.origin+'/api/graph',{headers,signal:AbortSignal.timeout(5000)});assert.equal(r.status,200);
  const body=await r.text();maxPayload=Math.max(maxPayload,Buffer.byteLength(body));const g=JSON.parse(body);
  const nodes=g.process_streams.flatMap(s=>s.nodes);const n=nodes.find(x=>x.process?.pid===fixture.pid&&x.harness==='codex');
  if(i>10){if(!n)misses++;assert.ok(misses<=3,'fixture disappearance');const m=g.resource_summary?.rows?.find(x=>x.pid===fixture.pid&&x.start_time_us===n?.process?.start_time_us);if(n)assert.ok(m&&m.resident_bytes>0,'resource identity');}
  assert.equal(g.session_feed.health,'disabled');assert.equal(g.semantic_delegation,'not_implemented');
  const v=Number(fs.readFileSync('/proc/'+child.pid+'/status','utf8').match(/^VmRSS:\s+(\d+)\s+kB/m)?.[1]);assert.ok(Number.isFinite(v)&&v>0);if(firstRss===null)firstRss=v;if(i>=60&&steady===null)steady=v;lastRss=v;minRss=Math.min(minRss,v);maxRss=Math.max(maxRss,v);
  samples++;const latency=performance.now()-t;totalLatency+=latency;latencyMax=Math.max(latencyMax,latency);if(i%10===0)save('running');
  await sleep(Math.max(0,1000-(performance.now()-t)));
 }
 save(stopping?'interrupted':(performance.now()-started>=duration*1000&&samples>=Math.floor(duration*0.95)?'completed':'interrupted'));
}catch(e){exitError=e.code||e.name+': '+e.message;save('failed');process.exitCode=1;}finally{if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'close');child.stdin.end();const t=setTimeout(()=>child.kill(),2500);await done;clearTimeout(t);}if(fixture&&fixture.exitCode===null&&fixture.signalCode===null){const done=once(fixture,'close');fixture.kill();await done;}fs.rmSync(dir,{recursive:true,force:true});}
