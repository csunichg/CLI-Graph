// Opt-in metadata ingress for a participating local orchestrator. It is not
// an engine, permission mechanism, process-ancestry heuristic or vendor auth.
import {createHmac,randomBytes} from 'node:crypto';
const actors=new Set(['codex','dsh','kimi-code','minimax-code','local-controller','local-worker']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const allowedNext={
 dispatched:['accepted','failed','cancelled'],accepted:['started','waiting_approval','failed','cancelled'],
 started:['waiting_approval','completed','failed','cancelled'],waiting_approval:['approved','denied','cancelled'],
 approved:['started','failed','cancelled'],denied:['cancelled'],completed:['result_returned'],
 failed:['result_returned'],cancelled:['result_returned'],result_returned:[]
};
const controllerKinds=new Set(['dispatched','approved','denied','cancelled']);
export class TaskReceipts {
 constructor({enabledActors=['codex'],clock=Date.now,maxTasks=128,maxEvents=2000}={}){
  if(!Array.isArray(enabledActors)||enabledActors.some(x=>!actors.has(x))||new Set(enabledActors).size!==enabledActors.length)throw Error('INVALID_RECEIPT_ACTORS');
  this.actors=new Set(enabledActors);this.clock=clock;this.maxTasks=maxTasks;this.maxEvents=maxEvents;this.salt=randomBytes(32);this.tasks=new Map();this.events=[];this.total=0;
 }
 key(id){return createHmac('sha256',this.salt).update(id).digest('hex');}
 accept(v){
  if(!exact(v,['schema_version','task_id','sequence','from','to','actor','kind'])||v.schema_version!==1||typeof v.task_id!=='string'||!uuid.test(v.task_id)||!Number.isSafeInteger(v.sequence)||v.sequence<1||!this.actors.has(v.from)||!this.actors.has(v.to)||v.from===v.to||!Object.hasOwn(allowedNext,v.kind))throw Error('INVALID_RECEIPT');
  if(v.actor!==(controllerKinds.has(v.kind)?v.from:v.to))throw Error('INVALID_RECEIPT_ACTOR');
  const k=this.key(v.task_id),t=this.tasks.get(k);
  if(t&&t.from===v.from&&t.to===v.to&&v.sequence===t.sequence&&v.kind===t.state)return {duplicate:true,task_key:k,state:t.state};
  if(!t){if(v.sequence!==1||v.kind!=='dispatched')throw Error('RECEIPT_START_REQUIRED');if(this.tasks.size>=this.maxTasks)throw Error('RECEIPT_CAPACITY');}
  else if(t.from!==v.from||t.to!==v.to||v.sequence!==t.sequence+1||!allowedNext[t.state].includes(v.kind))throw Error('RECEIPT_SEQUENCE_OR_STATE');
  if(this.events.length>=this.maxEvents)throw Error('RECEIPT_CAPACITY');
  const at=this.clock();if(!Number.isSafeInteger(at)||at<0)throw Error('INVALID_RECEIPT_CLOCK');
  const row={task_key:k,from:v.from,to:v.to,actor:v.actor,kind:v.kind,sequence:v.sequence,received_at_ms:at};
  this.events.push(row);this.total++;
  const terminal=['completed','failed','cancelled'].includes(v.kind)?v.kind:t?.outcome??null;
  this.tasks.set(k,{task_key:k,from:v.from,to:v.to,state:v.kind,sequence:v.sequence,first_ms:t?.first_ms??at,last_ms:at,outcome:terminal,result_observed:v.kind==='result_returned',approval:v.kind==='waiting_approval'?null:['approved','denied'].includes(v.kind)?v.kind:t?.approval??null});
  return {duplicate:false,task_key:k,state:v.kind};
 }
 snapshot({paused=false}={}){return {state:paused?'paused':'enabled',evidence:'authenticated_local_orchestrator_report',retention:'memory_only',at_capacity:this.tasks.size>=this.maxTasks||this.events.length>=this.maxEvents,tasks:[...this.tasks.values()].sort((a,b)=>b.last_ms-a.last_ms).map(x=>({...x})),events:this.events.map(x=>({...x}))};}
 reset(){this.tasks.clear();this.events=[];this.total=0;this.salt=randomBytes(32);}
}
