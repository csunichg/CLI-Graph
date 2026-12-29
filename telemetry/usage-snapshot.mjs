// Normalized upstream response metadata lacks absent-vs-zero presence bits.
// These statistics are lower bounds over observed records, always partial.
const keys=['harness','response_key','session_key','model_key','end_ms','input','output','cache_read','cache_write','reasoning'];
const opaque=/^[a-f0-9]{64}$/;
const metric=['input','output','cache_read','cache_write','reasoning'];
const token=x=>typeof x==='string'&&opaque.test(x);
const val=x=>x===null||Number.isSafeInteger(x)&&x>0&&x<=1e12;
function valid(row,enabled){return row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length===keys.length&&keys.every(k=>Object.hasOwn(row,k))&&enabled.has(row.harness)&&token(row.response_key)&&token(row.session_key)&&(row.model_key===null||token(row.model_key))&&Number.isSafeInteger(row.end_ms)&&row.end_ms>0&&metric.every(k=>val(row[k]));}
const aggregate=rows=>{
 const counts={},fields={};for(const m of metric){const nums=rows.map(r=>r[m]).filter(v=>v!==null);const sum=nums.reduce((a,b)=>a+b,0);counts[m]=nums.length&&Number.isSafeInteger(sum)?sum:null;fields[m]={reported:nums.length,unreported:rows.length-nums.length};}
 // Coverage describes only unique observed response rows, not all vendor
 // requests or billing. These normalized inputs cannot distinguish absent
 // from an actual zero, so both remain unreported rather than fabricated.
 let both=0,one=0,neither=0;for(const r of rows){const n=(r.input!==null?1:0)+(r.output!==null?1:0);if(n===2)both++;else if(n===1)one++;else neither++;}
 const coverage={scope:'observed_response_records',fields,input_output:{both_reported:both,one_reported:one,neither_reported:neither}};
 // This deliberately sums input+output only, not cache/reasoning breakdowns.
 const terms=rows.flatMap(r=>[r.input,r.output]).filter(v=>v!==null);const sum=terms.reduce((a,b)=>a+b,0);
 return {records:rows.length,known_token_sum:terms.length&&Number.isSafeInteger(sum)?sum:null,counts,coverage,completeness:'partial'};
};
const bindingKeys=['harness','response_key','session_key','task_key','evidence'];
const taskId=(h,s,t)=>h+':'+s+':'+t;
export function summarizeUsageSnapshot(rows,enabledModules,truncated,{taskBindings=[],tasks=[],projectBindings=[],observedAtMs=Date.now()}={}){
 if(!Array.isArray(rows)||rows.length>1000||typeof truncated!=='boolean'||!Array.isArray(taskBindings)||taskBindings.length>1000||!Array.isArray(tasks)||!Array.isArray(projectBindings))throw Error('INVALID_USAGE_SNAPSHOT');
 if(!Number.isSafeInteger(observedAtMs)||observedAtMs<0)throw Error('INVALID_USAGE_WINDOW_REFERENCE');
 const enabled=new Set(enabledModules),byKey=new Map();
 for(const row of rows){
  if(!valid(row,enabled))throw Error('INVALID_USAGE_OBSERVATION');
  const ordered=Object.fromEntries(keys.map(k=>[k,row[k]]));
  const k=row.harness+':'+row.response_key,prev=byKey.get(k);
  if(prev&&JSON.stringify(prev)!==JSON.stringify(ordered))throw Error('CONFLICTING_USAGE_OBSERVATION');
  byKey.set(k,ordered);
 }
 const rs=[...byKey.values()];
 // This mapping is accepted only after task lifecycle projection has
 // authenticated the module and anonymous session/turn identities. DSH is
 // currently the only verified provider with an explicit response turn.
 const knownTasks=new Set(tasks.map(t=>taskId(t.harness,t.session_key,t.task_key))),bound=new Map();
 for(const b of taskBindings){
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==bindingKeys.length||!bindingKeys.every(k=>Object.hasOwn(b,k))||b.harness!=='dsh'||b.evidence!=='explicit_response_turn'||![b.response_key,b.session_key,b.task_key].every(token))throw Error('INVALID_USAGE_TASK_BINDING');
  const id=b.harness+':'+b.response_key,r=byKey.get(id),task=taskId(b.harness,b.session_key,b.task_key);
  if(!r||r.session_key!==b.session_key||!knownTasks.has(task)||(bound.has(id)&&bound.get(id)!==task))throw Error('UNVERIFIED_USAGE_TASK_BINDING');
  bound.set(id,task);
 }
 // The current workspace metadata is not historical response attribution.
 // A separate view groups observed responses of sessions with exactly one
 // current explicit workspace. Ambiguous/missing sessions stay ungrouped.
 const workspaceKeys=new Map();
 for(const b of projectBindings){
  if(!b||!enabled.has(b.harness)||!token(b.session_key)||!token(b.project_key)||b.evidence!=='explicit_session_workspace')throw Error('INVALID_USAGE_PROJECT_BINDING');
  const id=b.harness+':'+b.session_key;if(!workspaceKeys.has(id))workspaceKeys.set(id,new Set());workspaceKeys.get(id).add(b.project_key);
 }
 const workspaceFor=r=>{const s=workspaceKeys.get(r.harness+':'+r.session_key);return s?.size===1?[...s][0]:null;};
 const group=(resolver,{skipUnknown=false}={})=>{const m=new Map();for(const r of rs){const id=resolver(r);if(skipUnknown&&id===null)continue;if(!m.has(id))m.set(id,[]);m.get(id).push(r);}return [...m].map(([key,values])=>({key,...aggregate(values)}));};
 return {source:'upstream_normalized_response_metadata',state:rs.length?'observed_partial':'unknown',truncated,...aggregate(rs),window_reference_ms:observedAtMs,by_time_window:[['hour',3600000],['day',86400000],['week',604800000]].map(([key,ms])=>({key,...aggregate(rs.filter(r=>r.end_ms<=observedAtMs&&r.end_ms>=Math.max(0,observedAtMs-ms)))})),future_timestamp_records:rs.filter(r=>r.end_ms>observedAtMs).length,by_module:group(r=>r.harness),by_session:group(r=>r.harness+':'+r.session_key),by_model:group(r=>r.harness+':'+(r.model_key||'unknown')),by_task:group(r=>bound.get(r.harness+':'+r.response_key)??null,{skipUnknown:true}),unattributed_task:aggregate(rs.filter(r=>!bound.has(r.harness+':'+r.response_key))),task_attribution:bound.size?'explicit_partial':'unknown',by_current_workspace:group(workspaceFor,{skipUnknown:true}),unattributed_current_workspace:aggregate(rs.filter(r=>workspaceFor(r)===null)),current_workspace_scope:'current_session_workspace_only',project_attribution:'unknown',cache_reasoning:'subcounts_not_added',persistence:'memory_only'};
}

