import test from 'node:test';import assert from 'node:assert/strict';
import {projectView} from '../ui/project-view.mjs';import {demoSnapshot} from '../ui/demo-snapshot.mjs';
const k=n=>n.toString(16).padStart(64,'0');
const task=(session,task,project,state='running')=>({harness:'codex',session_key:k(session),task_key:k(task),state,freshness:'recent_record',last_ms:123,project_scope:'current_session_workspace',project_keys:project.map(k)});
const bind=(session,project)=>({harness:'codex',session_key:k(session),project_key:k(project),evidence:'explicit_session_workspace'});
test('demo current groups and partial usage are based on explicit bindings, not process ancestry',()=>{
 const d=projectView(demoSnapshot(1000000));assert.equal(d.groups.length,2);assert.equal(d.groups[0].waiting,1);assert.equal(d.groups.reduce((s,g)=>s+g.sessions,0),4);assert.equal(d.groups.reduce((s,g)=>s+g.recorded_tasks,0),4);assert.equal(d.groups.reduce((s,g)=>s+g.usage.known_token_sum,0),18400);assert.equal(d.project_cost,'unknown');
});
test('conflicting or absent bindings stay ungrouped; stale and historical running is not current',()=>{
 const doc={mode:'live_linux',process_streams:[{nodes:[{id:'not-project-evidence'}]}],task_observation:{mode:'current',project_bindings:[bind(1,10),bind(2,10),bind(2,11)],tasks:[task(1,100,[10],'waiting_approval'),task(2,101,[10,11]),task(3,102,[10]),task(3,103,[],'failed')]},session_feed:{health:'ready',nodes:[{harness:'codex',id:'codex:'+k(1),status:'observed'}]}};
 const v=projectView(doc);assert.deepEqual(v.groups.map(g=>[g.key,g.sessions,g.recorded_tasks,g.waiting,g.failed,g.recent_running,g.usage]),[[k(10),1,1,1,0,0,null],[null,2,3,0,1,2,null]]);
 const s=projectView(doc,{disconnected:true});assert.ok(s.stale);assert.equal(s.groups[1].recent_running,0);assert.equal(s.groups[0].observed_sessions,0);
 const history=projectView({...doc,mode:'replay_capture'});assert.equal(history.groups.length,1);assert.equal(history.groups[0].key,null);assert.equal(history.groups[0].recent_running,0);
});
test('unknown usage stays unknown, ungrouped usage separate and duplicate tasks are not counted',()=>{
 const d={mode:'live_linux',task_observation:{project_bindings:[bind(1,10)],tasks:[task(1,100,[10]),task(1,100,[10])]},usage_summary:{state:'observed_partial',current_workspace_scope:'current_session_workspace_only',by_current_workspace:[{key:k(10),records:1,known_token_sum:null},{key:k(11),records:1,known_token_sum:10}],unattributed_current_workspace:{records:1,known_token_sum:0}}};
 const v=projectView(d);assert.equal(v.groups.length,2);assert.equal(v.groups[0].recorded_tasks,0);assert.equal(v.groups[0].usage.known_token_sum,null);assert.equal(v.groups[1].usage.known_token_sum,0);assert.equal(v.groups[1].sessions,0);
});
