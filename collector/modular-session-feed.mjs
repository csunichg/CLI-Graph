import {projectTaskSnapshot} from '../telemetry/task-timeline.mjs';
import {summarizeUsageSnapshot} from '../telemetry/usage-snapshot.mjs';
const allowed=new Set(['codex','dsh','kimi-code','minimax-code']);
const phases=new Set(['generating','tools','idle','unknown']);
const token=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const baseKeys=['kind','collector_instance_id','sequence','observed_at_ms','state','scope','enabled_modules','observations','usage_truncated','usage_observations'];
const taskKeys=['task_capable_modules','task_truncated','task_events','project_bindings','session_links'];
const validKeys=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
export class ModularSessionFeed {
  constructor(enabledModules=['codex'],{projectIdentityScope='service_run',standaloneDlc=false}={}){if(!Array.isArray(enabledModules)||!(enabledModules.includes('codex')||(standaloneDlc===true&&enabledModules.length===1&&['dsh','kimi-code','minimax-code'].includes(enabledModules[0])))||new Set(enabledModules).size!==enabledModules.length||enabledModules.some(x=>!allowed.has(x)))throw Error('INVALID_MODULES');if(!['service_run','device_local'].includes(projectIdentityScope))throw Error('INVALID_PROJECT_IDENTITY_SCOPE');this.projectIdentityScope=projectIdentityScope;this.modules=[...enabledModules].sort();this.harnesses=new Set(this.modules);this.instance=null;this.sequence=0;this.retired=new Set();this.health='unavailable';this.sessions=new Map();this.gaps=0;this.last=0;this.usageSummary=summarizeUsageSnapshot([],this.modules,false);this.taskObservation=projectTaskSnapshot({enabledModules:this.modules,projectIdentityScope:this.projectIdentityScope});}
  staleAll(){for(const n of this.sessions.values())n.status='stale';}
  disconnect(){this.health='unavailable';this.staleAll();this.usageSummary={...this.usageSummary,state:'stale'};this.taskObservation={...this.taskObservation,connection_state:'stale'};}
  apply(s){
    const hasUsageTaskBindings=validKeys(s,[...baseKeys,...taskKeys,'project_identity_scope','usage_task_bindings']);
    const hasScope=hasUsageTaskBindings||validKeys(s,[...baseKeys,...taskKeys,'project_identity_scope']);
    const hasTask=hasScope||validKeys(s,[...baseKeys,...taskKeys]);
    if((hasScope?s.project_identity_scope:'service_run')!==this.projectIdentityScope)throw Error('UNEXPECTED_PROJECT_IDENTITY_SCOPE');
    if((!hasTask&&!validKeys(s,baseKeys))||s.kind!=='p1_session_snapshot'||s.scope!=='module-scoped-v1'||!Array.isArray(s.enabled_modules)||JSON.stringify(s.enabled_modules)!==JSON.stringify(this.modules)||typeof s.collector_instance_id!=='string'||!token.test(s.collector_instance_id)||!Number.isSafeInteger(s.sequence)||s.sequence<1||!Number.isSafeInteger(s.observed_at_ms)||s.observed_at_ms<1||!['starting','running','no_sources'].includes(s.state)||!Array.isArray(s.observations)||s.observations.length>10000)throw new Error('INVALID_SESSION_SNAPSHOT');
    const observations=new Map();
    for(const o of s.observations){
      if(!validKeys(o,['harness','session_key','phase'])||!this.harnesses.has(o.harness)||typeof o.session_key!=='string'||! /^[a-f0-9]{64}$/.test(o.session_key)||!phases.has(o.phase))throw new Error('INVALID_SESSION_OBSERVATION');
      const id='session:'+o.harness+':'+o.session_key;
      if(observations.has(id)&&observations.get(id).phase!==o.phase)throw new Error('CONFLICTING_SESSION_OBSERVATION');
      observations.set(id,o);
    }
    let task=projectTaskSnapshot({enabledModules:this.modules,projectIdentityScope:this.projectIdentityScope});
    if(hasTask){
      if(!Array.isArray(s.task_capable_modules)||s.task_capable_modules.some(h=>!['codex','dsh'].includes(h)))throw Error('INVALID_TASK_CAPABILITIES');
      if(!Array.isArray(s.task_events)||s.task_events.some(e=>!observations.has('session:'+e?.harness+':'+e?.session_key)))throw Error('TASK_SESSION_OUTSIDE_SCOPE');
      task=projectTaskSnapshot({events:s.task_events,projectBindings:s.project_bindings,sessionLinks:s.session_links,observations:[...observations.values()],enabledModules:this.modules,capableModules:s.task_capable_modules,truncated:s.task_truncated,observed_at_ms:s.observed_at_ms,projectIdentityScope:this.projectIdentityScope});
    }
    const usage=summarizeUsageSnapshot(s.usage_observations,this.modules,s.usage_truncated,{taskBindings:hasUsageTaskBindings?s.usage_task_bindings:[],tasks:task.tasks,projectBindings:task.project_bindings,observedAtMs:s.observed_at_ms});
    if(this.retired.has(s.collector_instance_id))return false;
    if(this.instance!==s.collector_instance_id){if(this.instance)this.retired.add(this.instance);this.usageSummary=summarizeUsageSnapshot([],this.modules,false);this.instance=s.collector_instance_id;this.sequence=0;this.last=0;this.staleAll();}
    if(s.sequence<=this.sequence)return false;
    if(s.sequence!==this.sequence+1){this.gaps++;this.staleAll();}
    if(s.observed_at_ms<this.last){this.disconnect();return false;}
    this.sequence=s.sequence;this.last=s.observed_at_ms;this.usageSummary=usage;this.taskObservation={...task,connection_state:s.state==='running'?'current':'unavailable'};
    this.staleAll(); this.health=s.state==='running'?'ready':s.state==='starting'?'degraded':'no_sources';
    if(s.state==='running')for(const [id,o] of observations){
      const n=this.sessions.get(id);this.sessions.set(id,{id,kind:'session',harness:o.harness,phase:o.phase,status:'observed',first_seen_ms:n?.first_seen_ms??s.observed_at_ms,last_seen_ms:s.observed_at_ms,evidence:'anonymous_upstream_session_observation',process_binding:'unknown'});
    }
    const inactive=[...this.sessions.values()].filter(n=>n.status==='stale').sort((a,b)=>b.last_seen_ms-a.last_seen_ms);
    for(const [i,n] of inactive.entries())if(i>=200||s.observed_at_ms-n.last_seen_ms>600000)this.sessions.delete(n.id);
    return true;
  }
  snapshot(){return {health:this.health,identity_scope:'service_run_pseudonym',process_binding:'unknown',semantic_delegation:'not_implemented',last_seen_ms:this.last,sequence:this.sequence,gaps:this.gaps,nodes:[...this.sessions.values()].map(n=>({...n}))};}
}
