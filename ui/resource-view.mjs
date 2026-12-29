// Rendering projection, never converts unknown values to zero. CPU percentages
// are one-logical-core equivalents; memory sums can include shared pages.
const known=new Set(['codex','dsh','kimi-code','minimax-code']),int=x=>Number.isSafeInteger(x)&&x>=0;
const cpu=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1000000;
const num=x=>int(x)&&x>0;
export function resourceView(summary,{demo=false,stale=false}={}){
 const empty={state:'unknown',groups:[],rows:[],stale:false};
 if(!summary||summary.source!==(demo?'synthetic_demo':'verified_native_process_resources')||!['unknown','observed_partial','stale'].includes(summary.state)||summary.cpu_scope!=='one_logical_cpu'||summary.memory_scope!=='resident_working_set_not_unique'||!Array.isArray(summary.rows)||summary.rows.length>10000)return empty;
 const groups=new Map(),seen=new Set(),duplicates=new Set();for(const [h,count] of Object.entries(summary.eligible_by_module||{}))if(known.has(h)&&int(count)&&count<=10000)groups.set(h,{harness:h,eligible:count,cpu_count:0,memory_count:0,cpu_percent:null,resident_bytes:null});
 for(const r of summary.rows){if(!r||!num(r.pid)||!num(r.start_time_us)||!known.has(r.harness))continue;const k=r.pid+':'+r.start_time_us;if(seen.has(k))duplicates.add(k);else seen.add(k);}
 const rows=[];
 for(const r of summary.rows){if(!r||!num(r.pid)||!num(r.start_time_us)||!known.has(r.harness)||!groups.has(r.harness)||duplicates.has(r.pid+':'+r.start_time_us))continue;const g=groups.get(r.harness),c=cpu(r.cpu_percent)?r.cpu_percent:null,m=int(r.resident_bytes)?r.resident_bytes:null;
  if(c!==null){g.cpu_count++;g.cpu_percent=Math.round(((g.cpu_percent??0)+c)*10)/10;}
  if(m!==null){g.memory_count++;if(!g.memory_overflow){const sum=(g.resident_bytes??0)+m;if(int(sum))g.resident_bytes=sum;else{g.resident_bytes=null;g.memory_overflow=true;}}}
  rows.push({pid:r.pid,start_time_us:r.start_time_us,harness:r.harness,cpu_percent:c,resident_bytes:m});
 }
 for(const g of groups.values())if(g.cpu_count>g.eligible||g.memory_count>g.eligible)return empty;
 return {state:summary.state,stale:stale||summary.state==='stale',observed_at_ms:int(summary.observed_at_ms)?summary.observed_at_ms:null,groups:[...groups.values()].sort((a,b)=>a.harness.localeCompare(b.harness)),rows};
}
// Evidence intervals are not model execution latency, even after completion.
// Require two recorded events and a coherent starting record; never extend
// an interval using the current clock after the last received event.
export function observedTaskSpan(task){
 if(!task||task.conflict===true||task.missing_start!==false||!int(task.event_count)||task.event_count<2||!int(task.first_ms)||!int(task.last_ms)||task.last_ms<task.first_ms)return null;
 return task.last_ms-task.first_ms;
}
export function observedReceiptSpan(trace){
 if(!Array.isArray(trace)||trace.length<2)return null;
 let previous=null;for(let i=0;i<trace.length;i++){const e=trace[i];if(!e||e.sequence!==i+1||!int(e.received_at_ms)||previous!==null&&e.received_at_ms<previous)return null;previous=e.received_at_ms;}
 return trace.at(-1).received_at_ms-trace[0].received_at_ms;
}
