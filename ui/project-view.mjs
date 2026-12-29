// Presentation of explicitly recorded *current session* workspace bindings.
// Never infer project membership from process ancestry, vendor, PID, cwd, alias,
// historical task/receipt or usage size. Missing/conflicting bindings stay separate.
const ids=/^[a-f0-9]{64}$/,validId=x=>typeof x==='string'&&ids.test(x),vendors=new Set(['codex','dsh','kimi-code','minimax-code']);
const validSession=(h,s)=>vendors.has(h)&&validId(s),sessionId=(h,s)=>h+':'+s;
const int=x=>Number.isSafeInteger(x)&&x>=0;
const stateKeys=new Set(['dispatched','accepted','running','waiting_approval','completed','failed','cancelled','interrupted','ended_unknown','unknown']);
const empty=key=>({key,sessions:0,observed_sessions:0,tools:[],recorded_tasks:0,waiting:0,failed:0,recent_running:0,stale:0,last_activity_ms:null,usage:null});
export function projectView(snapshot,{disconnected=false}={}){
 const taskDoc=snapshot?.task_observation,sessionDoc=snapshot?.session_feed;
 const historical=snapshot?.mode==='replay_capture'||taskDoc?.mode==='historical',paused=snapshot?.monitor_control?.paused===true;
 const stale=disconnected||taskDoc?.connection_state==='stale'||sessionDoc?.health==='unavailable'||paused||historical;
 const groups=new Map(),group=key=>{if(!groups.has(key))groups.set(key,empty(key));return groups.get(key);};
 const sessions=new Map(),bindings=new Map(),tasks=new Map();
 const addSession=(h,s,observed=false)=>{if(!validSession(h,s))return;const id=sessionId(h,s),old=sessions.get(id);sessions.set(id,{h,s,observed:observed||old?.observed===true});};
 if(!historical)for(const b of taskDoc?.project_bindings||[]){
  if(!validSession(b?.harness,b?.session_key)||!validId(b.project_key)||b.evidence!=='explicit_session_workspace')continue;
  const id=sessionId(b.harness,b.session_key);if(!bindings.has(id))bindings.set(id,new Set());bindings.get(id).add(b.project_key);addSession(b.harness,b.session_key);
 }
 for(const n of sessionDoc?.nodes||[]){if(typeof n?.id!=='string')continue;addSession(n.harness,n.id.split(':').at(-1),!stale&&n.status==='observed');}
 for(const t of taskDoc?.tasks||[]){
  if(!validSession(t?.harness,t?.session_key)||!validId(t.task_key)||!stateKeys.has(t.state))continue;
  const id=sessionId(t.harness,t.session_key)+':'+t.task_key;
  if(tasks.has(id)){tasks.set(id,null);continue;}tasks.set(id,t);addSession(t.harness,t.session_key);
 }
 const workspace=id=>bindings.get(id)?.size===1?[...bindings.get(id)][0]:null;
 function addTool(g,h){if(!g.tools.includes(h))g.tools.push(h);}
 for(const [id,s] of sessions){const g=group(workspace(id));g.sessions++;if(s.observed)g.observed_sessions++;addTool(g,s.h);}
 for(const t of tasks.values()){
  if(!t)continue;const k=workspace(sessionId(t.harness,t.session_key)),unique=t.project_scope==='current_session_workspace'&&Array.isArray(t.project_keys)&&t.project_keys.length===1&&t.project_keys[0]===k;
  const g=group(unique?k:null);g.recorded_tasks++;addTool(g,t.harness);
  if(t.state==='waiting_approval'&&!t.conflict)g.waiting++;
  if(t.state==='failed'&&!t.conflict)g.failed++;
  if(t.state==='running'&&t.freshness==='recent_record'&&!stale&&!t.conflict)g.recent_running++;
  if(stale||t.freshness==='stale'||t.conflict)g.stale++;
  if(int(t.last_ms))g.last_activity_ms=Math.max(g.last_activity_ms??0,t.last_ms);
 }
 // Usage remains a separate current-session grouping, not historical project
 // costs. Unknown/missing values stay null, not zero. Never sum shared projects.
 const usage=snapshot?.usage_summary;
 if(!historical&&usage?.current_workspace_scope==='current_session_workspace_only'){
  const bindUsage=(k,row)=>{if(!row||!int(row.records)||row.records===0||!groups.has(k))return;groups.get(k).usage={records:row.records,known_token_sum:int(row.known_token_sum)?row.known_token_sum:null,stale:stale||usage.state==='stale'};};
  for(const row of usage.by_current_workspace||[])if(validId(row.key))bindUsage(row.key,row);
  if(usage.unattributed_current_workspace?.records>0){group(null);bindUsage(null,usage.unattributed_current_workspace);}
 }
 const result=[...groups.values()];for(const g of result)g.tools.sort();
 return {stale,historical,groups:result.sort((a,b)=>b.waiting-a.waiting||b.failed-a.failed||b.recent_running-a.recent_running||Number(a.key===null)-Number(b.key===null)||(a.key||'').localeCompare(b.key||'')),source:'explicit_current_session_workspace',project_cost:'unknown'};
}
