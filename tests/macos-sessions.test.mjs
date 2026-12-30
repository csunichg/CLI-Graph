import {liveInsights} from '../collector/macos/efficiency.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createScanner} from '../collector/macos/sessions.mjs';
import {ModularSessionFeed} from '../collector/modular-session-feed.mjs';
import {macWorkbench} from '../collector/macos/workbench.mjs';
const unix=process.platform!=='win32';
function fixture(t){
 const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'mac-graph-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const d=new Date(),stamp=d.toISOString();
 const dir=path.join(home,'sessions',String(d.getFullYear()),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0'));
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'rollout-synthetic.jsonl');
 const event=payload=>JSON.stringify({timestamp:stamp,type:'event_msg',payload})+'\n';
 const usage=event({type:'token_count',info:{last_token_usage:{input_tokens:100,output_tokens:26,cached_input_tokens:70,reasoning_output_tokens:9},total_token_usage:{total_tokens:9321}}});
 fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:'private-id',cwd:'/private/workspace'}})+'\n'+
   event({type:'task_started',turn_id:'private-turn'})+event({type:'user_message',message:'private-prompt'})+
   usage+usage+event({type:'task_complete',turn_id:'private-turn',last_agent_message:'private-answer'}));
 return {file,dir,home,event};
}
test('anonymous Mac reader counts only per-response usage and explicit task markers',{skip:!unix},t=>{
 const {home,file,event}=fixture(t),scan=createScanner(home),feed=new ModularSessionFeed();
 const first=scan();assert.doesNotMatch(JSON.stringify(first),/private|rollout/);
 feed.apply(first);assert.equal(feed.taskObservation.tasks[0].state,'completed');
 assert.equal(feed.usageSummary.known_token_sum,126);assert.equal(feed.usageSummary.records,1);
 assert.equal(feed.usageSummary.counts.cache_read,70);
 feed.apply(scan());assert.equal(feed.usageSummary.known_token_sum,126);
 fs.appendFileSync(file,event({type:'turn_aborted',turn_id:'second'})+'{"partial":');
 feed.apply(scan());assert.equal(feed.taskObservation.tasks.length,2);
 assert.equal(feed.usageSummary.truncated,true);
 assert.notEqual(createScanner(home)().observations[0].session_key,first.observations[0].session_key);
});
test('Mac reader ignores links, unrelated files and missing sources',{skip:!unix},t=>{
 const {home,dir,file}=fixture(t),scan=createScanner(home);
 fs.linkSync(file,path.join(dir,'other.jsonl'));
 fs.symlinkSync(file,path.join(dir,'rollout-symlink.jsonl'));
 assert.equal(scan().state,'no_sources');
 fs.rmSync(path.join(home,'sessions'),{recursive:true});assert.equal(scan().observations.length,0);
});
test('macOS workbench requires consent and drops session state on downgrade',{skip:process.platform!=='darwin'||!fs.existsSync('build/macos-process-exporter')},async t=>{
 const {home}=fixture(t);
 const {provider,consumerSetup,consumerMonitorMode:mode}=macWorkbench({home,directory:home});
 t.after(()=>provider.stop());provider.start();
 assert.ok(consumerSetup.snapshot().started);assert.equal(provider.snapshot().session_feed.health,'disabled');
 assert.throws(()=>mode.switch({mode:'detailed',session_modules:['codex']}),/CONSENT/);
 const consent='local_session_metadata_v1';
 assert.throws(()=>mode.switch({mode:'detailed',session_modules:['dsh'],consent}),/UNAVAILABLE/);
 mode.switch({mode:'detailed',session_modules:['codex'],consent});
 for(let i=0;i<50&&provider.snapshot().session_feed.health!=='ready';i++)await delay(100);
 const s=provider.snapshot();assert.equal(s.session_feed.health,'ready');
 assert.equal(s.mac_efficiency.rows[0].tokens,126);assert.equal(s.mac_efficiency.rows[0].completed,1);
 assert.equal(s.usage_summary.known_token_sum,126);assert.equal(s.task_observation.tasks[0].state,'completed');
 assert.doesNotMatch(JSON.stringify(s),/private-prompt|private-id|private-answer|private-turn/);
 mode.switch({mode:'basic'});assert.equal(provider.snapshot().usage_summary,null);
 assert.equal(provider.snapshot().mac_efficiency,null);
 assert.equal(provider.snapshot().session_feed.nodes.length,0);
});

test('Mac scanner bounds large rollout reads and handles split UTF-8 headers',{skip:!unix},t=>{
 const {home,file,event}=fixture(t),scan=createScanner(home);
 const limit=2*1024*1024;
 const tail='x'.repeat(limit)+'\n'+event({type:'turn_started',turn_id:'fixture'});
 const write=cwd=>fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:'same',cwd}})+'\n'+tail);
 write('/short');
 let bytes=0;
 const read=fs.readSync;
 t.mock.method(fs,'readSync',function(...args){
  const n=read(...args);
  bytes+=n;
  return n;
 });
 const sample=scan();
 assert.equal(sample.task_events.length,1);
 assert.equal(sample.usage_truncated,true);
 assert.ok(bytes<=limit+4096);
 bytes=0;
 assert.deepEqual(scan().task_events,sample.task_events);
 assert.equal(bytes,0);
 write('/'+'界'.repeat(3000));
 const long=scan();
 assert.equal(long.observations[0].session_key,sample.observations[0].session_key);
 assert.notEqual(long.project_bindings[0].project_key,sample.project_bindings[0].project_key);
 assert.deepEqual(long.task_events,sample.task_events);
 write('/'+'x'.repeat(limit));
 assert.equal(scan().state,'no_sources');
});

function command(n,code=1,cmd='private-build',at=Date.now()){
 const call_id='private-call-'+n;
 const rec=payload=>JSON.stringify({type:'response_item',timestamp:new Date(at).toISOString(),payload})+'\n';
 return rec({type:'function_call',name:'exec_command',call_id,arguments:JSON.stringify({cmd,workdir:'/private/project'})})+
   rec({type:'function_call_output',call_id,output:typeof code==='string'?code:
     'Chunk ID: abc\nWall time: 1.2 seconds\nProcess exited with code '+code+'\nOutput:\nprivate-error'});
}
test('efficiency reports anonymous, bounded failure streaks and clears live status',{skip:!unix},t=>{
 const {home,file,event}=fixture(t);
 let data;
 const scan=createScanner(home,result=>{data=result;});
 const at=Date.now()+100;
 fs.appendFileSync(file,event({type:'task_started',turn_id:'private-run'})+
    command(1,1,undefined,at)+command(2,1,undefined,at+5000)+command(3,1,undefined,at+10000));
 const sample=scan(at+10000);
 assert.doesNotMatch(JSON.stringify({data,sample}),/private|command_key|call_id/);
 const row=data.rows[0];
 assert.equal(row.tokens,126);assert.equal(row.started,2);assert.equal(row.completed,1);
 assert.equal(row.commands,3);assert.equal(row.errors,3);assert.equal(row.episodes,1);
 assert.equal(row.latest.span_ms,10000);
 assert.equal(liveInsights(data,at+10000).warnings,1);
 assert.equal(liveInsights(data,at+30000),null);
 scan(at+140000);assert.equal(liveInsights(data,at+140000).warnings,0);
 fs.appendFileSync(file,command(4,0,undefined,at+15000));
 scan(at+15000);assert.equal(liveInsights(data,at+15000).warnings,0);
 assert.equal(data.rows[0].commands,4);
});
test('ignore polling, duplicate IDs, changed errors, long gaps, unrelated turns and stdout',{skip:!unix},t=>{
 const {home,file,event}=fixture(t),start=id=>event({type:'task_started',turn_id:id});
 let data;
 const scan=createScanner(home,r=>{data=r;});
 const base=fs.readFileSync(file,'utf8')+start('next'),at=Date.now()+100;
 for(const middle of [
   command(2,0),command(2,2),command(1),command(2,1,'different'),
   command(2,'text\nExit code: 1'),command(2,1,undefined,at+340000),
   command(2)+start('other'),command(2)+event({type:'task_complete',turn_id:'next'})
 ]){
  fs.writeFileSync(file,base+command(1)+middle+command(3));
  scan();assert.equal(data.rows[0].episodes,0);
 }
});
