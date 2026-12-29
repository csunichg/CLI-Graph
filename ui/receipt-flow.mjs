// Actor-level task flow presentation. Never binds receipts to PID/session
// identities, never uses process ancestry to infer delegation.
const actors=new Set(['codex','dsh','kimi-code','minimax-code','local-controller','local-worker']);
const keyPattern=/^[a-f0-9]{64}$/;
const transitions={dispatched:['accepted','failed','cancelled'],accepted:['started','waiting_approval','failed','cancelled'],started:['waiting_approval','completed','failed','cancelled'],waiting_approval:['approved','denied','cancelled'],approved:['started','failed','cancelled'],denied:['cancelled'],completed:['result_returned'],failed:['result_returned'],cancelled:['result_returned'],result_returned:[]};
const controller=new Set(['dispatched','approved','denied','cancelled']);
const terminal=new Set(['completed','failed','cancelled','result_returned','denied']);
const at=x=>Number.isSafeInteger(x)&&x>=0;
const knownKey=x=>typeof x==='string'&&keyPattern.test(x);
const kindOk=x=>typeof x==='string'&&Object.hasOwn(transitions,x);
function checkTask(t,events){
 if(!t||!knownKey(t.task_key)||!actors.has(t.from)||!actors.has(t.to)||t.from===t.to||!kindOk(t.state)||
    !Number.isSafeInteger(t.sequence)||t.sequence<1||!at(t.first_ms)||!at(t.last_ms)||events.length!==t.sequence)return null;
 let prior=null,accepted=null,returned=null,outcome=null,clockOrdered=true;
 for(let i=0;i<events.length;i++){
  const e=events[i];if(!e||e.task_key!==t.task_key||e.from!==t.from||e.to!==t.to||e.sequence!==i+1||!at(e.received_at_ms)||!kindOk(e.kind)||
   e.actor!==(controller.has(e.kind)?t.from:t.to)||(i===0?e.kind!=='dispatched':!transitions[prior.kind].includes(e.kind)))return null;
  if(prior&&e.received_at_ms<prior.received_at_ms)clockOrdered=false;
  if(e.kind==='accepted')accepted=e;if(e.kind==='result_returned')returned=e;if(['completed','failed','cancelled','denied'].includes(e.kind))outcome=e.kind;prior=e;
 }
 if(prior.kind!==t.state||prior.received_at_ms!==t.last_ms||events[0].received_at_ms!==t.first_ms)return null;
 return {accepted,returned,outcome,last:prior,clockOrdered};
}
const compareRows=(a,b)=>a.priority-b.priority||b.last_ms-a.last_ms||a.task_key.localeCompare(b.task_key);
export function receiptFlowView(snapshot,{now=Date.now(),paused=false,disconnected=false,replay=false,demo=false}={}){
 const empty={available:false,active:false,confirmed:0,unconfirmed:0,invalid:0,pairs:[],rows:[],attention:[]};
 if(!snapshot||snapshot.evidence!==(demo?'synthetic_demo':'authenticated_local_orchestrator_report')||snapshot.retention!=='memory_only'||
    !['enabled','paused'].includes(snapshot.state)||!Array.isArray(snapshot.tasks)||snapshot.tasks.length>128||
    !Array.isArray(snapshot.events)||snapshot.events.length>2000)return empty;
 const active=snapshot.state==='enabled'&&!paused&&!disconnected&&!replay;
 const byTask=new Map(),duplicates=new Map(),pairs=new Map();let confirmed=0,unconfirmed=0,invalid=0;const rows=[];
 for(const e of snapshot.events){if(!e||!knownKey(e.task_key))continue;if(!byTask.has(e.task_key))byTask.set(e.task_key,[]);byTask.get(e.task_key).push(e);}
 const fresh=e=>active&&at(now)&&e&&now>=e.received_at_ms&&now-e.received_at_ms<5000;
 for(const t of snapshot.tasks)if(t&&knownKey(t.task_key))duplicates.set(t.task_key,(duplicates.get(t.task_key)||0)+1);
 for(const t of snapshot.tasks){
  if(!t||duplicates.get(t.task_key)!==1){invalid++;continue;}
  const checked=checkTask(t,byTask.get(t.task_key)||[]);if(!checked){invalid++;continue;}
  // Even a returned failure before acceptance does not prove the receiving
  // actor accepted a task. Keep it outside the confirmed directed edges.
  const accepted=!!checked.accepted,returned=accepted&&!!checked.returned;
  // A transfer animation describes only the matched acceptance or return, not
  // a dispatched command. Waiting or failed/completed execution must not move.
  const motion=checked.clockOrdered&&accepted?(returned&&fresh(checked.returned)?'return':!terminal.has(t.state)&&t.state!=='waiting_approval'&&fresh(checked.accepted)?'outbound':null):null;
  const quiet=active&&checked.clockOrdered&&at(now)&&now>=t.last_ms&&now-t.last_ms>=300000&&!terminal.has(t.state)&&t.state!=='waiting_approval';
  const failed=checked.outcome==='failed'||checked.outcome==='denied';
  const priority=t.state==='waiting_approval'?0:failed?1:quiet?2:terminal.has(t.state)?4:3;
  const trace=(byTask.get(t.task_key)||[]).map(e=>({task_key:t.task_key,sequence:e.sequence,actor:e.actor,kind:e.kind,received_at_ms:e.received_at_ms}));
  const row={task_key:t.task_key,from:t.from,to:t.to,state:t.state,last_ms:t.last_ms,accepted,returned,motion,quiet,failed,priority,trace};rows.push(row);
  if(!accepted){unconfirmed++;continue;}confirmed++;
  const id=t.from+'>'+t.to;let p=pairs.get(id);
  if(!p){p={id,from:t.from,to:t.to,count:0,working:0,waiting:0,ended:0,returned:0,latest:null,target:null,motion:null,motionAt:-1};pairs.set(id,p);}
  p.count++;if(t.state==='waiting_approval')p.waiting++;else if(terminal.has(t.state))p.ended++;else p.working++;if(checked.returned)p.returned++;
  if(!p.latest||t.last_ms>p.latest.last_ms||t.last_ms===p.latest.last_ms&&t.task_key.localeCompare(p.latest.task_key)<0)p.latest={task_key:t.task_key,state:t.state,last_ms:t.last_ms};
  if(!p.target||compareRows(row,p.target)<0)p.target=row;
  const transfer=checked.returned||checked.accepted;if(motion&&transfer.received_at_ms>p.motionAt){p.motion=motion;p.motionAt=transfer.received_at_ms;}
 }
 rows.sort(compareRows);const attention=active?rows.filter(x=>x.priority<=2):[];
 return {available:true,active,confirmed,unconfirmed,invalid,rows,attention,pairs:[...pairs.values()].sort((a,b)=>compareRows(a.target,b.target)||a.id.localeCompare(b.id))};
}
