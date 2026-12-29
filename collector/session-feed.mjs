const harnesses=new Set(['codex','kimi-code','minimax-code']);
const phases=new Set(['generating','tools','idle','unknown']);
const token=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const validKeys=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
export class SessionFeed {
  constructor(){this.instance=null;this.sequence=0;this.retired=new Set();this.health='unavailable';this.sessions=new Map();this.gaps=0;this.last=0;}
  staleAll(){for(const n of this.sessions.values())n.status='stale';}
  disconnect(){this.health='unavailable';this.staleAll();}
  apply(s){
    if(!validKeys(s,['kind','collector_instance_id','sequence','observed_at_ms','state','scope','observations'])||s.kind!=='p1_session_snapshot'||s.scope!=='three-target-harnesses'||typeof s.collector_instance_id!=='string'||!token.test(s.collector_instance_id)||!Number.isSafeInteger(s.sequence)||s.sequence<1||!Number.isSafeInteger(s.observed_at_ms)||s.observed_at_ms<1||!['starting','running','no_sources'].includes(s.state)||!Array.isArray(s.observations)||s.observations.length>10000)throw new Error('INVALID_SESSION_SNAPSHOT');
    const observations=new Map();
    for(const o of s.observations){
      if(!validKeys(o,['harness','session_key','phase'])||!harnesses.has(o.harness)||typeof o.session_key!=='string'||! /^[a-f0-9]{64}$/.test(o.session_key)||!phases.has(o.phase))throw new Error('INVALID_SESSION_OBSERVATION');
      const id='session:'+o.harness+':'+o.session_key;
      if(observations.has(id)&&observations.get(id).phase!==o.phase)throw new Error('CONFLICTING_SESSION_OBSERVATION');
      observations.set(id,o);
    }
    if(this.retired.has(s.collector_instance_id))return false;
    if(this.instance!==s.collector_instance_id){if(this.instance)this.retired.add(this.instance);this.instance=s.collector_instance_id;this.sequence=0;this.last=0;this.staleAll();}
    if(s.sequence<=this.sequence)return false;
    if(s.sequence!==this.sequence+1){this.gaps++;this.staleAll();}
    if(s.observed_at_ms<this.last){this.disconnect();return false;}
    this.sequence=s.sequence;this.last=s.observed_at_ms;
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
