import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticView,diagnosticExport} from '../telemetry/diagnostic-view.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
import {PausableProvider} from '../collector/pausable-provider.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
const k='a'.repeat(64),q='b'.repeat(64);
test('filter shared diagnosis by level, source, time, exact project and task; export only preview fields',()=>{
 const log=new DiagnosticLog();
 log.add('module_abi_mismatch',{time_ms:1000,module_id:'minimax-code',project_key:k,task_key:q,expected_abi:127,actual_abi:137});
 log.add('collector_start',{time_ms:900});
 log.add('collector_connection_lost',{time_ms:1010,module_id:'minimax-code'});
 const data=log.preview();
 data.entries[0].label='secret raw prompt /home/private';
 data.entries[0].path='C:/Users/private';data.entries[0].authorization='Bearer secret';data.entries.push({code:'raw_error',level:'error',last_ms:1000,repeat:1});
 const v=diagnosticView(data,{level:'error',module:'minimax-code',project:k,task:q,since:999});
 assert.equal(v.total,3);assert.equal(v.rows.length,1);assert.deepEqual(v.projects,[k]);assert.deepEqual(v.tasks,[q]);
 const exp=diagnosticExport(v.rows);assert.equal(exp.entries[0].expected_abi,127);assert.equal(exp.entries[0].actual_abi,137);assert.equal(exp.entries[0].project,k.slice(0,8));
 assert.doesNotMatch(JSON.stringify(exp),/secret|private|Bearer|project_key|task_key|authorization|raw_error/);
 assert.equal(diagnosticView(data,{module:'unknown'}).rows.length,1);
 assert.equal(diagnosticView(data,{task:'unknown'}).rows.length,2);
 assert.equal(diagnosticView(data,{since:1011}).rows.length,0);
});
test('explicit authenticated diagnostic clear removes actual live and archived memory logs, never touches files or collectors',async()=>{
 const tracked=[]; const factory=()=>{const log=new DiagnosticLog(),obj={start(){log.add('collector_start');},stop(){log.add('collector_stop');},clearDiagnostics(){log.clear();},snapshot(){return {diagnostic_log:log.preview(),process_streams:[]}},log};tracked.push(obj);return obj};
 const p=new PausableProvider(factory),app=await startGraphServer(p); const auth={Origin:app.origin,'X-Graph-Token':app.token};
 const post=(headers,body)=>fetch(app.origin+'/api/diagnostics/clear',{method:'POST',headers,...(body?{body}:{})});
 try{
  assert.equal(p.snapshot().diagnostic_log.entries.length,1);
  assert.equal((await post({})).status,403);
  assert.equal((await post({'X-Graph-Token':app.token})).status,403);
  assert.equal((await post(auth,'x')).status,400);
  assert.equal(p.snapshot().diagnostic_log.entries.length,1);
  assert.equal((await post(auth)).status,200);
  assert.equal(tracked[0].log.preview().entries.length,0);assert.equal(p.snapshot().monitor_control.running,true);
  tracked[0].log.add('collector_connection_lost');
  p.pause();assert.ok(p.snapshot().diagnostic_log.entries.length>0);
  assert.equal((await post(auth)).status,200);
  assert.equal(p.snapshot().diagnostic_log.entries.length,0);assert.equal(p.snapshot().monitor_control.paused,true);
  p.resume();assert.ok(p.snapshot().diagnostic_log.entries.some(e=>e.code==='collector_start'));assert.equal(p.snapshot().monitor_control.generation,2);
 }finally{await app.stop();}
});
test('unsupported diagnostic source does not pretend to clear',async()=>{
 const p=new PausableProvider(()=>({start(){},stop(){},snapshot(){return {diagnostic_log:{entries:[]}}}})),app=await startGraphServer(p);
 try{const r=await fetch(app.origin+'/api/diagnostics/clear',{method:'POST',headers:{Origin:app.origin,'X-Graph-Token':app.token}});assert.equal(r.status,409);}finally{await app.stop();}
});
