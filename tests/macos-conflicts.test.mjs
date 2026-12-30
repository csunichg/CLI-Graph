import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createScanner} from '../collector/macos/sessions.mjs';
import {liveInsights} from '../collector/macos/efficiency.mjs';
import {menuStatus} from '../collector/macos/status.mjs';
import {patchTracker,findConflicts} from '../collector/macos/conflicts.mjs';

const now=Date.now();
const event=(id,file,success=true)=>({type:'patch_apply_end',call_id:id,success,changes:{[file]:{type:'update'}}});
const tracker=base=>patchTracker(base,(...args)=>JSON.stringify(args));
test('only distinct successful edits overlap, not shared workspaces, forks or failed writes',()=>{
 const a=tracker('/repo'),b=tracker('/repo'),c=tracker('/other');
 const check=()=>findConflicts([a,b,c].map(({writes},session)=>({writes,session})),now).conflicts.length;
 a.observe('event_msg',event('1','src/a'),now-1);
 b.observe('event_msg',event('1','src/a'),now-1);
 c.observe('event_msg',event('2','src/a'),now-1);
 b.observe('event_msg',event('3','src/b'),now);
 b.observe('event_msg',event('4','src/a',false),now);
 assert.equal(check(),0);
 b.observe('event_msg',event('5','./src/a'),now);
 assert.equal(check(),1);
});
test('scanner pairs successful patch output, redacts labels and expires cached edits',{skip:process.platform==='win32'},t=>{
 const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'mac-conflict-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const date=new Date(now),dir=path.join(home,'sessions',String(date.getFullYear()),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0'));
 fs.mkdirSync(dir,{recursive:true});
 const rec=(type,payload)=>JSON.stringify({type,payload,timestamp:date.toISOString()})+'\n';
 const file=i=>path.join(dir,'rollout-'+i+'.jsonl');
 for(const i of [1,2])fs.writeFileSync(file(i),rec('session_meta',{id:'private-'+i,cwd:'/private/repo'}));
 fs.appendFileSync(file(1),rec('event_msg',event('private-call','src/secret.swift')));
 fs.appendFileSync(file(2),rec('response_item',{type:'custom_tool_call',name:'apply_patch',call_id:'private-id',input:'private-patch'}));
 let sample;
 const scan=createScanner(home,s=>{sample=s;});
 scan(now);assert.equal(sample.overlap.conflicts.length,0);
 const output=JSON.stringify({metadata:{exit_code:0},output:'Success. Updated the following files:\nM /private/repo/src/secret.swift\n'});
 fs.appendFileSync(file(2),rec('response_item',{type:'custom_tool_call_output',call_id:'private-id',output}));
 const data=scan(now);
 assert.doesNotMatch(JSON.stringify({sample,data}),/private|secret|swift/);
 const info=liveInsights(sample,now);
 assert.equal(info.overlap.count,1);assert.equal(info.overlap.writers,2);
 assert.equal(info.overlap.conflicts[0].edits.length,2);
 scan(now+300000);assert.equal(sample.overlap.conflicts.length,0);
});
test('menu shows observed processes and distinct counts, pause clears alerts',()=>{
 const s={process_streams:[{health:'ready',nodes:[{status:'observed'},{status:'exited'}]}],session_feed:{health:'ready'},
   mac_efficiency:{warnings:1,overlap:{count:2,writers:4}}};
 assert.equal(menuStatus(s),'GRAPH_STATUS detailed 1 1 4 2');
 assert.equal(menuStatus({...s,monitor_control:{paused:true}}),'GRAPH_STATUS paused 0 0 0 0');
 assert.equal(menuStatus({session_feed:{health:'disabled'}}),'GRAPH_STATUS basic-offline 0 0 0 0');
});
