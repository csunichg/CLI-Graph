// Local attention summary: receipt evidence, runtime records, and collector
// health are independent categories. Never assert the same underlying task
// across sources, or infer a failed/stuck task from elapsed time or OS state.
const knownId=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const vendors=new Set(['codex','dsh','kimi-code','minimax-code']);
const validTime=x=>Number.isSafeInteger(x)&&x>=0;
const priority={approval:0,failure:1,connection:2,quiet:3};
const sourceOrder={receipt:0,runtime:1,connection:2};
export function attentionView(snapshot,receiptView,{now=Date.now(),paused=false,disconnected=false,historical=false,demo=false}={}){
 if(!snapshot||!validTime(now)||paused||historical||snapshot.consumer?.started===false)return [];
 if(!demo&&!['live_linux','live_windows','live_macos','unavailable'].includes(snapshot.mode))return [];
 const rows=[];
 if(disconnected){
  return [{source:'connection',kind:'connection',focus_ref:null,last_ms:null,key:'connection:service'}];
 }
 if(receiptView?.active===true&&Array.isArray(receiptView.attention))for(const t of receiptView.attention.slice(0,128)){
  if(!knownId(t.task_key)||!validTime(t.last_ms)||t.last_ms>now)continue;
  const kind=t.state==='waiting_approval'?'approval':t.failed===true?'failure':t.quiet===true?'quiet':null;if(!kind)continue;
  rows.push({source:'receipt',kind,focus_ref:'receipt:'+t.task_key,last_ms:t.last_ms,key:'receipt:'+t.task_key,harness:t.to,task_key:t.task_key});
 }
 const data=snapshot.task_observation;
 if(data?.connection_state==='current'&&Array.isArray(data.tasks)){
  const observed=new Set((Array.isArray(snapshot.session_feed?.nodes)?snapshot.session_feed.nodes:[]).filter(x=>x?.status==='observed'&&vendors.has(x.harness)&&typeof x.id==='string'&&knownId(x.id.split(':').at(-1))).map(x=>x.harness+':'+x.id.split(':').at(-1)));
  const counts=new Map();
  for(const t of data.tasks.slice(0,2000)){if(!t||!vendors.has(t.harness)||!knownId(t.session_key)||!knownId(t.task_key))continue;const k=t.harness+':'+t.session_key+':'+t.task_key;counts.set(k,(counts.get(k)||0)+1);}
  for(const t of data.tasks.slice(0,2000)){
   if(!t||!vendors.has(t.harness)||!knownId(t.session_key)||!knownId(t.task_key)||!validTime(t.last_ms)||t.last_ms>now||t.conflict!==false)continue;
   const id=t.harness+':'+t.session_key+':'+t.task_key,age=now-t.last_ms;
   if(counts.get(id)!==1)continue;
   const recent=t.freshness==='recent_record'&&age<=120000;
   const observedSession=observed.has(t.harness+':'+t.session_key);
   const kind=t.state==='waiting_approval'&&recent&&observedSession?'approval':
     t.state==='failed'&&t.freshness==='recorded_terminal'&&age<=300000?'failure':
     ['dispatched','accepted','running','waiting_approval'].includes(t.state)&&observedSession&&age>=300000&&age<=86400000?'quiet':null;
   if(kind)rows.push({source:'runtime',kind,focus_ref:'runtime:'+id,key:'runtime:'+id,last_ms:t.last_ms,harness:t.harness,task_key:t.task_key});
  }
 }
 // A missing or disabled adapter is not a connection failure. An active
 // provider explicitly reports lost connection or failed collector readings.
 if(!demo&&snapshot.monitor_control?.running===true){
  const streams=Array.isArray(snapshot.process_streams)?snapshot.process_streams:[];
  const failedCollector=streams.some(s=>s?.health==='unavailable')&&((snapshot.diagnostics?.process?.errors??0)>0||(snapshot.diagnostics?.process?.restarts??0)>0);
  if(failedCollector||data?.connection_state==='stale'||data?.connection_state==='partial')rows.push({source:'connection',kind:'connection',focus_ref:null,last_ms:null,key:'connection:collector'});
 }
 return rows.sort((a,b)=>priority[a.kind]-priority[b.kind]||sourceOrder[a.source]-sourceOrder[b.source]||(b.last_ms??0)-(a.last_ms??0)||a.key.localeCompare(b.key));
}
