// Isolated session producer aggregation. Each partition is validated against
// its own exact enabled module set before combining. One failed child never
// stops or fabricates status for another producer.
import {ModularSessionFeed} from './modular-session-feed.mjs';
import {projectTaskSnapshot} from '../telemetry/task-timeline.mjs';
import {summarizeUsageSnapshot} from '../telemetry/usage-snapshot.mjs';
function idTask(x){return x.harness+':'+x.session_key+':'+x.task_key;}
function idResponse(x){return x.harness+':'+x.response_key;}
export class PartitionedSessionFeed{
 constructor(enabled,parts,{projectIdentityScope='service_run'}={}){
  if(!Array.isArray(enabled)||!Array.isArray(parts)||parts.length<2||parts.length>4||!parts.every(p=>p&&typeof p.id==='string'&&Array.isArray(p.modules))||new Set(parts.map(p=>p.id)).size!==parts.length)throw Error('INVALID_SESSION_PARTITIONS');
  const flattened=parts.flatMap(p=>p.modules).sort();
  if(new Set(flattened).size!==flattened.length||JSON.stringify(flattened)!==JSON.stringify([...enabled].sort()))throw Error('INVALID_SESSION_PARTITIONS');
  this.enabled=[...enabled].sort();this.projectIdentityScope=projectIdentityScope;
  this.parts=new Map(parts.map(p=>[p.id,{modules:[...p.modules],feed:new ModularSessionFeed(p.modules,{projectIdentityScope,standaloneDlc:p.modules.length===1&&['dsh','kimi-code','minimax-code'].includes(p.modules[0])}),latest:null}]));
  this.compose();
 }
 apply(id,raw){const p=this.parts.get(id);if(!p)throw Error('UNKNOWN_SESSION_PARTITION');if(!p.feed.apply(raw))return false;p.latest=raw;this.compose();return true;}
 disconnect(id){const p=this.parts.get(id);if(!p)throw Error('UNKNOWN_SESSION_PARTITION');p.feed.disconnect();this.compose();}
 compose(){
  const all=[...this.parts.values()],ready=all.filter(p=>p.feed.health==='ready'),partial=ready.length!==all.length;
  // Only healthy data contributes to a current partial aggregate. When every
  // producer is unavailable, retain last observation explicitly as stale.
  const selected=ready.length?ready:all.filter(p=>p.latest?.state==='running');
  const snapshots=selected.map(p=>p.latest).filter(Boolean),capable=[...new Set(snapshots.flatMap(s=>s.task_capable_modules||[]))].sort();
  const bound=(rows,max,key)=>rows.sort((a,b)=>b[key]-a[key]).slice(0,max);
  const observations=snapshots.flatMap(s=>s.observations),eventRows=snapshots.flatMap(s=>s.task_events||[]),responseRows=snapshots.flatMap(s=>s.usage_observations||[]);
  const events=bound(eventRows,2000,'occurred_at_ms'),usage=bound(responseRows,1000,'end_ms');
  const projectRows=snapshots.flatMap(s=>s.project_bindings||[]),linkRows=snapshots.flatMap(s=>s.session_links||[]);
  const truncated=partial||snapshots.some(s=>s.task_truncated===true||s.usage_truncated===true)||eventRows.length>2000||responseRows.length>1000||projectRows.length>400||linkRows.length>400||observations.length>10000;
  this.taskObservation=projectTaskSnapshot({events,projectBindings:projectRows.slice(0,400),sessionLinks:linkRows.slice(0,400),observations:observations.slice(0,10000),enabledModules:this.enabled,capableModules:capable,truncated,observed_at_ms:snapshots.length?Math.max(...snapshots.map(s=>s.observed_at_ms)):null,projectIdentityScope:this.projectIdentityScope});
  const taskKeys=new Set(this.taskObservation.tasks.map(idTask)),responseKeys=new Set(usage.map(idResponse));
  const bindings=snapshots.flatMap(s=>s.usage_task_bindings||[]).filter(b=>taskKeys.has(idTask(b))&&responseKeys.has(idResponse(b)));
  this.usageSummary=summarizeUsageSnapshot(usage,this.enabled,truncated,{taskBindings:bindings,tasks:this.taskObservation.tasks,projectBindings:this.taskObservation.project_bindings,observedAtMs:snapshots.length?Math.max(...snapshots.map(s=>s.observed_at_ms)):0});
  this.taskObservation={...this.taskObservation,connection_state:ready.length?(partial?'partial':'current'):snapshots.length?'stale':'unavailable'};
  if(!ready.length&&snapshots.length)this.usageSummary={...this.usageSummary,state:'stale'};
  this.health=ready.length?(partial?'degraded':'ready'):all.every(p=>p.feed.health==='no_sources')?'no_sources':'unavailable';
 }
 snapshot(){
  const partitions=[...this.parts].map(([id,p])=>({id,modules:p.modules,health:p.feed.health,last_seen_ms:p.feed.last}));
  const nodes=[...this.parts.values()].flatMap(p=>p.feed.snapshot().nodes);
  return {health:this.health,identity_scope:'service_run_pseudonym',process_binding:'unknown',semantic_delegation:'not_implemented',last_seen_ms:Math.max(0,...partitions.map(p=>p.last_seen_ms)),partitions,nodes};
 }
}
