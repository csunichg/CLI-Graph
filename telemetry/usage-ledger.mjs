// Evidence-only, bounded, local usage ledger. Adapters must submit explicitly
// observed provider counts, never estimates, prompts, or raw session IDs.
const opaque=/^[a-f0-9]{64}$/,moduleId=/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const metrics=['input','output','cache_read','cache_write','reasoning'];
const fields=['schema_version','event_key','module_id','session_key','task_key','project_key','model_key','counter_key','epoch_key','sequence','observed_at_ms','occurred_at_ms','mode','first_is_zero_origin','input_includes_cache','output_includes_reasoning','counts'];
const exact=(o,ks)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const key=x=>typeof x==='string'&&opaque.test(x);
const opt=x=>x===null||key(x);
const ts=x=>Number.isSafeInteger(x)&&x>=0;
const count=x=>x===null||(Number.isSafeInteger(x)&&x>=0&&x<=1000000000000);
export function validateUsage(e){
 if(!exact(e,fields)||e.schema_version!==1||!key(e.event_key)||typeof e.module_id!=='string'||e.module_id.length>48||!moduleId.test(e.module_id)||
 !key(e.session_key)||![e.task_key,e.project_key,e.model_key].every(opt)||!key(e.counter_key)||!key(e.epoch_key)||
 !ts(e.sequence)||!ts(e.observed_at_ms)||!ts(e.occurred_at_ms)||!['delta','cumulative'].includes(e.mode)||
 typeof e.first_is_zero_origin!=='boolean'||![true,false,null].includes(e.input_includes_cache)||![true,false,null].includes(e.output_includes_reasoning)||
 !exact(e.counts,metrics)||!metrics.every(k=>count(e.counts[k])))throw Error('INVALID_USAGE_EVENT');
 return Object.fromEntries(fields.map(k=>[k,k==='counts'?Object.fromEntries(metrics.map(m=>[m,e.counts[m]])):e[k]]));
}
const total=(values)=>values.every(v=>v!==null)&&Number.isSafeInteger(values.reduce((a,b)=>a+b,0))?values.reduce((a,b)=>a+b,0):null;
export function normalizedCounts(e,raw=e.counts){
 const input=e.input_includes_cache===true?raw.input:e.input_includes_cache===false?total([raw.input,raw.cache_read,raw.cache_write]):null;
 const output=e.output_includes_reasoning===true?raw.output:e.output_includes_reasoning===false?total([raw.output,raw.reasoning]):null;
 // Included sub-counts are breakdowns only. Invalid overlap is unknown.
 const cacheRead=raw.cache_read!==null&&input!==null&&raw.cache_read>input?null:raw.cache_read;
 const cacheWrite=raw.cache_write!==null&&input!==null&&raw.cache_write>input?null:raw.cache_write;
 const overlap=cacheRead!==null&&cacheWrite!==null&&input!==null&&cacheRead+cacheWrite>input;
 const reasoning=raw.reasoning!==null&&output!==null&&raw.reasoning>output?null:raw.reasoning;
 return {input,output,cache_read:overlap?null:cacheRead,cache_write:overlap?null:cacheWrite,reasoning,total:total([input,output])};
}
export class UsageLedger{
 constructor({enabledModules=[],maxEvents=10000}={}){
  if(!Array.isArray(enabledModules)||!Number.isInteger(maxEvents)||maxEvents<1||maxEvents>100000)throw Error('INVALID_USAGE_LEDGER');
  this.enabled=new Set(enabledModules);this.maxEvents=maxEvents;this.events=new Map();this.overflow=false;this.conflicts=0;
 }
 apply(raw){
  const e=validateUsage(raw);if(!this.enabled.has(e.module_id))throw Error('USAGE_MODULE_DISABLED');
  const previous=this.events.get(e.event_key);
  if(previous){if(JSON.stringify(previous)!==JSON.stringify(e)){this.conflicts++;throw Error('CONFLICTING_USAGE_EVENT');}return false;}
  // Avoid silently truncating earlier counter bases. Stop accepting new
  // observations and mark the visible window incomplete when at capacity.
  if(this.events.size>=this.maxEvents){this.overflow=true;return false;}
  this.events.set(e.event_key,e);return true;
 }
 rows(){
  const groups=new Map(),out=[];let ambiguous=0,unknownBaseline=0;
  // Source + session + counter + epoch prevents mixing cumulative counters.
  // Duplicate event identities already removed above.
  for(const e of this.events.values()){
   const k=JSON.stringify([e.module_id,e.session_key,e.counter_key,e.epoch_key]);
   if(!groups.has(k))groups.set(k,[]);groups.get(k).push(e);
  }
  for(const list of groups.values()){
   list.sort((a,b)=>a.sequence-b.sequence||a.observed_at_ms-b.observed_at_ms||a.event_key.localeCompare(b.event_key));
   if(new Set(list.map(e=>e.mode)).size!==1){ambiguous++;continue;}
   if(list[0].mode==='delta'){
    const counts=new Map();for(const e of list)counts.set(e.sequence,(counts.get(e.sequence)||0)+1);
    for(const e of list){if(counts.get(e.sequence)!==1){ambiguous++;continue;}out.push({event:e,counts:normalizedCounts(e)});}
    continue;
   }
   let prev=null,broken=false;
   for(let i=0;i<list.length;i++){
    const e=list[i];
    if(broken)continue;
    if(list[i+1]?.sequence===e.sequence){ambiguous++;broken=true;continue;}
    if(!prev){
     if(e.first_is_zero_origin)out.push({event:e,counts:normalizedCounts(e)});
     else unknownBaseline++;
     prev=e;continue;
    }
    if(e.first_is_zero_origin||e.input_includes_cache!==prev.input_includes_cache||e.output_includes_reasoning!==prev.output_includes_reasoning||
       e.model_key!==prev.model_key||metrics.some(k=>e.counts[k]!==null&&prev.counts[k]!==null&&e.counts[k]<prev.counts[k])){ambiguous++;broken=true;continue;}
    const delta=Object.fromEntries(metrics.map(k=>[k,e.counts[k]===null||prev.counts[k]===null?null:e.counts[k]-prev.counts[k]]));
    const attributed={...e,...(e.task_key!==prev.task_key?{task_key:null}:{}),...(e.project_key!==prev.project_key?{project_key:null}:{})};
    out.push({event:attributed,counts:normalizedCounts(e,delta)});prev=e;
   }
  }
  return {rows:out,ambiguous,unknownBaseline};
 }
 summary({module_id=null,project_key=null,session_key=null,task_key=null,model_key=null}={}){
  const r=this.rows();const rows=r.rows.filter(x=>((module_id===null||x.event.module_id===module_id)&&(project_key===null||x.event.project_key===project_key)&&(session_key===null||x.event.session_key===session_key)&&(task_key===null||x.event.task_key===task_key)&&(model_key===null||x.event.model_key===model_key)));
  const counts={};for(const k of [...metrics,'total']){const values=rows.map(r=>r.counts[k]);const known=values.filter(v=>v!==null);const value=known.length?total(known):null;counts[k]={value,complete:value!==null&&known.length>0&&known.length===values.length&&!this.overflow&&!r.ambiguous&&!r.unknownBaseline&&!this.conflicts};}
  return {state:rows.length?'observed':'unknown',event_count:rows.length,counts,partial:this.overflow||r.ambiguous>0||r.unknownBaseline>0||this.conflicts>0||Object.values(counts).some(c=>!c.complete),overflow:this.overflow,ambiguous:r.ambiguous,unknown_baseline:r.unknownBaseline,conflicts:this.conflicts};
 }
}

