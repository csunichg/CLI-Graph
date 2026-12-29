// Evidence-only task lifecycle projection. A provider must authenticate and
// scope its metadata before calling this function. No process ancestry, names,
// prompts or raw workspace paths may be used to synthesize semantic events.
const opaque=/^[a-f0-9]{64}$/;
const kinds=new Set(['dispatched','accepted','started','step_started','waiting_approval','resumed','completed','failed','cancelled','interrupted','ended_unknown','result_returned']);
const terminals=new Set(['completed','failed','cancelled','interrupted','ended_unknown']);
const exact=(o,ks)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const key=x=>typeof x==='string'&&opaque.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const eventKeys=['harness','session_key','task_key','event_key','kind','occurred_at_ms','source_order'];
const bindingKeys=['harness','session_key','project_key','evidence'];
const linkKeys=['harness','parent_session_key','child_session_key','evidence'];
const statusFor=k=>({dispatched:'dispatched',accepted:'accepted',started:'running',step_started:'running',waiting_approval:'waiting_approval',resumed:'running',completed:'completed',failed:'failed',cancelled:'cancelled',interrupted:'interrupted',ended_unknown:'ended_unknown'})[k]||'unknown';
const token=(h,k)=>h+':'+k;
const canon=(v,keys)=>Object.fromEntries(keys.map(k=>[k,v[k]]));
function assertEvent(e,enabled){
 if(!exact(e,eventKeys)||!enabled.has(e.harness)||![e.session_key,e.task_key,e.event_key].every(key)||!kinds.has(e.kind)||!int(e.occurred_at_ms)||!int(e.source_order)||e.source_order<1)throw Error('INVALID_TASK_EVENT');
 return canon(e,eventKeys);
}
function distinct(arr,keyFn,keys,error){
 const m=new Map();
 for(const x of arr){const k=keyFn(x),old=m.get(k),v=canon(x,keys);if(old&&JSON.stringify(old)!==JSON.stringify(v))throw Error(error);m.set(k,v);}
 return [...m.values()];
}
function summarizeTask(events){
 const first=events[0],out={harness:first.harness,task_key:first.task_key,session_key:first.session_key,state:'unknown',first_ms:first.occurred_at_ms,last_ms:first.occurred_at_ms,result_observed:false,missing_start:true,conflict:false,event_count:events.length};
 const counts=new Map();for(const e of events)counts.set(e.source_order,(counts.get(e.source_order)||0)+1);
 for(const e of events){
  if(counts.get(e.source_order)!==1){out.conflict=true;continue;}
  out.last_ms=Math.max(out.last_ms,e.occurred_at_ms);
  if(e.kind==='result_returned'){out.result_observed=true;continue;}
  const wanted=statusFor(e.kind);
  if(terminals.has(out.state)){if(wanted!==out.state)out.conflict=true;continue;}
  // A repeated or earlier lifecycle marker cannot take execution backwards.
  if((out.state==='running'||out.state==='waiting_approval')&&(wanted==='accepted'||wanted==='dispatched')){out.conflict=true;continue;}
  if(e.kind==='dispatched'||e.kind==='accepted'||e.kind==='started')out.missing_start=false;
  out.state=wanted;out.last_event_key=e.event_key;
 }
 return out;
}
/** Recompute from a bounded native metadata snapshot. No history is invented,
 * and session links are session lineage, NOT proof of task dispatch or result.
 */
export function projectTaskSnapshot({events=[],projectBindings=[],sessionLinks=[],observations=[],enabledModules=[],capableModules=[],truncated=false,at_ms=null,observed_at_ms=null,projectIdentityScope='service_run'}={}){
 if(!['service_run','device_local'].includes(projectIdentityScope)||![events,projectBindings,sessionLinks,observations,enabledModules,capableModules].every(Array.isArray)||events.length>2000||projectBindings.length>400||sessionLinks.length>400||observations.length>10000||typeof truncated!=='boolean'||!(at_ms===null||int(at_ms))||!(observed_at_ms===null||int(observed_at_ms)))throw Error('INVALID_TASK_SNAPSHOT');
 const enabled=new Set(enabledModules),capable=new Set(capableModules);
 if(enabled.size!==enabledModules.length||capable.size!==capableModules.length||capableModules.some(x=>!enabled.has(x)))throw Error('INVALID_TASK_CAPABILITIES');
 const valid=events.map(e=>assertEvent(e,enabled));
 // Only source modules explicitly declaring verified lifecycle metadata may
 // produce task events, even if another module is enabled for processes.
 if(valid.some(e=>!capable.has(e.harness)))throw Error('TASK_SOURCE_NOT_CAPABLE');
 const unique=distinct(valid,e=>token(e.harness,e.event_key),eventKeys,'CONFLICTING_TASK_EVENT');
 const filtered=unique.filter(e=>at_ms===null||e.occurred_at_ms<=at_ms);
 const timeline=[...filtered].sort((a,b)=>a.occurred_at_ms-b.occurred_at_ms||a.source_order-b.source_order||a.event_key.localeCompare(b.event_key));
 const byTask=new Map();
 for(const e of filtered){const id=JSON.stringify([e.harness,e.session_key,e.task_key]);if(!byTask.has(id))byTask.set(id,[]);byTask.get(id).push(e);}
 const tasks=[...byTask.values()].map(es=>summarizeTask(es.sort((a,b)=>a.source_order-b.source_order||a.occurred_at_ms-b.occurred_at_ms||a.event_key.localeCompare(b.event_key))));
 const sessions=new Set(observations.filter(o=>o&&enabled.has(o.harness)&&key(o.session_key)).map(o=>token(o.harness,o.session_key)));
 const bindings=[];
 for(const b of projectBindings){
  if(!exact(b,bindingKeys)||!enabled.has(b.harness)||!key(b.session_key)||!key(b.project_key)||b.evidence!=='explicit_session_workspace')throw Error('INVALID_PROJECT_BINDING');
  if(sessions.has(token(b.harness,b.session_key)))bindings.push(canon(b,bindingKeys));
 }
 const validBindings=distinct(bindings,b=>JSON.stringify([b.harness,b.session_key,b.project_key]),bindingKeys,'CONFLICTING_PROJECT_BINDING');
 // Current workspace metadata is not automatically historical task attribution.
 const bySession=new Map();for(const b of validBindings){const id=token(b.harness,b.session_key);if(!bySession.has(id))bySession.set(id,new Set());bySession.get(id).add(b.project_key);}
 for(const t of tasks){t.project_keys=at_ms===null?[...(bySession.get(token(t.harness,t.session_key))||[])].sort():[];t.project_scope=t.project_keys.length?'current_session_workspace':'unknown';t.freshness=at_ms!==null?'historical':terminals.has(t.state)?'recorded_terminal':observed_at_ms===null||observed_at_ms<t.last_ms||observed_at_ms-t.last_ms>120000?'stale':'recent_record';}
 const candidate=new Map(),ambiguous=new Set();
 for(const l of sessionLinks){
  if(!exact(l,linkKeys)||!capable.has(l.harness)||![l.parent_session_key,l.child_session_key].every(key)||l.evidence!=='explicit_parent_session_header')throw Error('INVALID_SESSION_LINK');
  if(l.parent_session_key===l.child_session_key)continue;
  const from=token(l.harness,l.parent_session_key),to=token(l.harness,l.child_session_key);
  if(!sessions.has(from)||!sessions.has(to))continue;
  if(candidate.has(to)&&candidate.get(to).from!==from)ambiguous.add(to);
  candidate.set(to,{...canon(l,linkKeys),from,to,kind:'session_lineage'});
 }
 for(const a of ambiguous)candidate.delete(a);
 // Explicit metadata may itself be corrupt; drop cycles rather than invent an order.
 const cyclic=new Set();
 for(const [child] of candidate){const seen=new Set();let cur=child;while(candidate.has(cur)){if(seen.has(cur)){for(const k of seen)cyclic.add(k);break;}seen.add(cur);cur=candidate.get(cur).from;}}
 for(const k of cyclic)candidate.delete(k);
 return {state:capable.size===0?'not_supported':'observed_metadata',capable_modules:[...capable],truncated,mode:at_ms===null?'current':'historical',tasks:tasks.sort((a,b)=>b.last_ms-a.last_ms||a.task_key.localeCompare(b.task_key)),timeline,project_bindings:at_ms===null?validBindings:[],session_links:at_ms===null?[...candidate.values()]:[],ambiguous_session_links:ambiguous.size+cyclic.size,task_dispatch:'not_verified',project_identity_scope:projectIdentityScope};
}

