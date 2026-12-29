import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {LocalHistory,historyProjection,currentHistory} from '../telemetry/local-history.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
const key=n=>n.toString(16).padStart(64,'0'),DAY=86400000;
function make(t,evidence='runtime_metadata'){
 const log=new DiagnosticLog();log.add('module_abi_mismatch',{time_ms:t,module_id:'minimax-code',expected_abi:127,actual_abi:137,task_key:key(2),project_key:key(4)});
 const diagnostic_log=log.preview();diagnostic_log.entries[0].label='raw secret';diagnostic_log.entries[0].raw='C:/Users/private';
 return {task_observation:{evidence_class:evidence,connection_state:'current',capable_modules:['codex'],timeline:[{harness:'codex',event_key:key(1),session_key:key(3),task_key:key(2),kind:'started',occurred_at_ms:t,prompt:'SECRET PRIVATE PROMPT'}]},diagnostic_log,monitor_control:{running:true,paused:false}};
}
function receipts(t){return {evidence:'authenticated_local_orchestrator_report',state:'enabled',events:[{task_key:key(5),from:'codex',to:'dsh',actor:'codex',kind:'dispatched',sequence:1,received_at_ms:t,raw_id:'private'}]};}
function fixture(fn){const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'graph-history-test-'));try{return fn(tmp);}finally{fs.rmSync(tmp,{recursive:true,force:true});}}
test('history projection keeps distinct evidence and archive-specific pseudonyms, never raw contents or project claims',()=>{
 const now=DAY*100,s=make(now-1),r=historyProjection(s,receipts(now-1),key(7),now);
 assert.deepEqual(r.map(x=>x.source),['runtime_metadata','orchestrator_report','diagnostic']);
 assert.equal(r[0].project_key,null);assert.notEqual(r[0].task_key,key(2));assert.notEqual(r[1].task_key,key(5));assert.equal(r[2].expected_abi,127);
 const json=JSON.stringify(r);for(const x of ['SECRET','private','prompt',key(1),key(2),key(3),key(4),key(5)])assert.ok(!json.includes(x));
 assert.equal(historyProjection(make(now-1,'public_fixture'),receipts(now-1),key(7),now).filter(x=>x.source==='runtime_metadata').length,0);
 assert.equal(currentHistory(s,null,now).historical_only,true);
});
test('opt-in archive reopens, deduplicates, rolls retention, protects clear watermark and never restores live state',()=>fixture(tmp=>{
 const base=path.join(tmp,'data');let now=DAY*100;
 let h=new LocalHistory(base,1,{clock:()=>now});
 h.capture(make(now-1),receipts(now-1));assert.equal(h.view().records.length,0);now+=20;
 h.capture(make(now-10),receipts(now-10));h.capture(make(now-10),receipts(now-10));
 assert.equal(h.view().records.length,3);const saved=h.view().records;
 assert.throws(()=>new LocalHistory(base,1,{clock:()=>now}),/EEXIST/);
 h.close();h=new LocalHistory(base,1,{clock:()=>now});
 assert.deepEqual(h.view().records,saved);
 h.clear();h.capture(make(now-10),receipts(now-10));assert.equal(h.view().records.length,0);
 h.close();h=new LocalHistory(base,1,{clock:()=>now});h.capture(make(now-10),receipts(now-10));assert.equal(h.view().records.length,0);
 now+=11;h.capture(make(now-1),receipts(now-1));assert.equal(h.view().records.length,3);
 now+=DAY+1;assert.equal(h.view().records.length,0);h.close();
 assert.equal(fs.existsSync(path.join(base,'anonymous-history','writer.lock')),false);
 const file=path.join(base,'anonymous-history','records.json');
 assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).records.length,0);
 if(process.platform!=='win32')assert.equal(fs.statSync(file).mode&0o077,0);
}));
test('unsafe archive files are refused and never modified: hard link, symlink on Linux, malformed file',()=>fixture(tmp=>{
 const base=path.join(tmp,'data'),h=new LocalHistory(base,7);h.close();
 const file=path.join(base,'anonymous-history','records.json'),target=path.join(tmp,'target');fs.unlinkSync(file);fs.writeFileSync(target,'unchanged',{mode:0o600});
 fs.linkSync(target,file);assert.throws(()=>new LocalHistory(base,7),/UNSAFE_HISTORY_FILE/);assert.equal(fs.readFileSync(target,'utf8'),'unchanged');fs.unlinkSync(file);
 if(process.platform!=='win32'){fs.symlinkSync(target,file);assert.throws(()=>new LocalHistory(base,7),/UNSAFE_HISTORY_FILE/);assert.equal(fs.readFileSync(target,'utf8'),'unchanged');fs.unlinkSync(file);}
 fs.writeFileSync(file,'{"bad":true}',{mode:0o600});assert.throws(()=>new LocalHistory(base,7),/INVALID_HISTORY_ARCHIVE/);assert.equal(fs.readFileSync(file,'utf8'),'{"bad":true}');
}));
test('retention has a strict record bound and excludes future or stale external records',()=>fixture(tmp=>{
 let now=80*DAY;const h=new LocalHistory(path.join(tmp,'data'),7,{clock:()=>now});now+=10000;
 const s=make(now-1);s.task_observation.timeline=Array.from({length:2000},(_,i)=>({...s.task_observation.timeline[0],event_key:key(100+i),occurred_at_ms:now-2-i}));
 h.capture(s,receipts(now-1));
 const s2=make(now-2);s2.task_observation.timeline=Array.from({length:2000},(_,i)=>({...s2.task_observation.timeline[0],event_key:key(5000+i),occurred_at_ms:now-2-i}));
 s2.task_observation.timeline.push({...s2.task_observation.timeline[0],event_key:key(9000),occurred_at_ms:now+1});
 h.capture(s2,null);assert.equal(h.view().records.length,3000);assert.ok(h.view().records.every(r=>r.time_ms<=now));
 h.close();
}));
test('history HTTP default disk-free, explicit same-origin enable/disable/clear, independent from live graph',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'graph-history-http-')),base=path.join(tmp,'data');let s=make(Date.now()-1000);
 let app;try{
  app=await startGraphServer({start(){},stop(){},snapshot(){return s;}},{historyDirectory:base,receiptActors:['codex','dsh']});
  const auth={Origin:app.origin,'X-Graph-Token':app.token},post=(route,headers=auth,body)=>fetch(app.origin+route,{method:'POST',headers,...(body?{body}:{})}),get=route=>fetch(app.origin+route,{headers:{'X-Graph-Token':app.token}});
  assert.equal(fs.existsSync(base),false);assert.equal((await fetch(app.origin+'/api/history')).status,401);
  assert.equal((await (await get('/api/history')).json()).retention,'memory_only');assert.equal(fs.existsSync(base),false);
  assert.equal((await post('/api/history/enable/7',{})).status,403);assert.equal((await post('/api/history/enable/7',auth,'x')).status,400);assert.equal(fs.existsSync(base),false);
  assert.equal((await post('/api/history/enable/7')).status,200);assert.equal((await (await get('/api/history')).json()).retention,'local_opt_in');
  assert.equal((await post('/api/history/enable/1')).status,409);
  // No polling by UI needed: in-service periodic capture sees newly observed metadata.
  s=make(Date.now()+0);
  await new Promise(r=>setTimeout(r,2200));
  let captured=await (await get('/api/history')).json();assert.equal(captured.records.length,2);
  const accepted=await fetch(app.origin+'/api/integration/receipt',{method:'POST',headers:{'X-Receipt-Token':app.receiptToken,'Content-Type':'application/json'},body:JSON.stringify({schema_version:1,task_id:'12345678-1234-4123-8123-123456789abc',sequence:1,from:'codex',to:'dsh',actor:'codex',kind:'dispatched'})});assert.equal(accepted.status,200);
  captured=await (await get('/api/history')).json();assert.equal(captured.records.length,3);
  const before=await (await get('/api/graph')).json();assert.equal(before.task_observation.timeline.length,1);assert.equal(before.history_retention.enabled,true);
  assert.equal((await post('/api/history/clear',{})).status,403);
  const clear=await post('/api/history/clear');assert.equal(clear.status,200);assert.equal((await clear.json()).records.length,0);
  assert.equal((await (await get('/api/graph')).json()).task_observation.timeline.length,1);
  assert.equal((await post('/api/history/disable')).status,200);assert.equal((await (await get('/api/history')).json()).retention,'memory_only');
  assert.equal((await post('/api/history/clear')).status,409);
 }finally{await app?.stop();fs.rmSync(tmp,{recursive:true,force:true});}
});
