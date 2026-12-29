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
test('Mac reader preserves provider zero counters as distinct from missing',{skip:!unix},t=>{
 const {home,file,event}=fixture(t);fs.appendFileSync(file,event({type:'token_count',info:{last_token_usage:{input_tokens:0,output_tokens:0,cached_input_tokens:0},total_token_usage:{total_tokens:9322}}}));
 const rs=createScanner(home)().usage_observations;assert.equal(rs.length,2);assert.equal(rs[1].input,0);assert.equal(rs[1].output,0);assert.equal(rs[1].cache_read,0);assert.equal(rs[1].reasoning,null);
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
 assert.equal(consumerSetup.snapshot().started,false);assert.equal(provider.generation,0);assert.equal(provider.paused,true);
 consumerSetup.startGuided(['codex']);
 assert.ok(consumerSetup.snapshot().started);assert.equal(provider.snapshot().session_feed.health,'disabled');
 assert.throws(()=>mode.switch({mode:'detailed',session_modules:['codex']}),/CONSENT/);
 const consent='local_session_metadata_v1';
 assert.throws(()=>mode.switch({mode:'detailed',session_modules:['dsh'],consent}),/UNAVAILABLE/);
 mode.switch({mode:'detailed',session_modules:['codex'],consent});
 for(let i=0;i<50&&provider.snapshot().session_feed.health!=='ready';i++)await delay(100);
 const s=provider.snapshot();assert.equal(s.session_feed.health,'ready');
 assert.equal(s.usage_summary.known_token_sum,126);assert.equal(s.task_observation.tasks[0].state,'completed');
 assert.doesNotMatch(JSON.stringify(s),/private-prompt|private-id|private-answer|private-turn/);
 mode.switch({mode:'basic'});assert.equal(provider.snapshot().usage_summary,null);
 assert.equal(provider.snapshot().session_feed.nodes.length,0);
});
