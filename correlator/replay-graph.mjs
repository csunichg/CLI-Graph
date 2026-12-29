import { assertEvent, processKey, streamKey } from '../protocol/validate.mjs';
const markStale = s => {
  for(const n of s.nodes.values()) if(n.status!=='exited'){n.status='stale';n.missing_count=0;}
  for(const e of s.edges.values()) if(e.status!=='closed') e.status='stale';
};
const matching=(a,b)=>['snapshot_id','observed_at_ms','collector_instance_id'].every(k=>a[k]===b[k]);
export class ReplayGraph {
  constructor(){this.streams=new Map();}
  apply(raw){
    const e=assertEvent(raw),key=streamKey(e);
    let s=this.streams.get(key);
    if(!s){s={context:{host_id:e.host_id,boot_id:e.boot_id,source:e.source,evidence_class:e.evidence_class,scope:e.scope},instance:null,retired:new Set(),sequence:0,lastSource:0,lastTime:0,pending:null,nodes:new Map(),edges:new Map(),health:'unavailable',reconcile:true,diagnostics:{duplicate_or_late:0,gaps:0,discarded_snapshots:0,retired:0}};this.streams.set(key,s);}
    if(s.retired.has(e.collector_instance_id)){s.diagnostics.retired++;return false;}
    if(s.instance!==e.collector_instance_id){
      if(s.instance!==null)s.retired.add(s.instance);
      if(s.pending)s.diagnostics.discarded_snapshots++;
      s.instance=e.collector_instance_id;s.sequence=0;s.lastSource=0;s.lastTime=0;s.pending=null;s.reconcile=true;s.health='degraded';markStale(s);
    }
    if(e.sequence<=s.sequence){s.diagnostics.duplicate_or_late++;return false;}
    if(e.sequence!==s.sequence+1){
      s.diagnostics.gaps++;
      if(s.pending)s.diagnostics.discarded_snapshots++;
      s.pending=null;s.reconcile=true;s.health='degraded';markStale(s);
    }
    s.sequence=e.sequence;
    switch(e.kind){
      case 'collector_health':
        if(s.pending)s.diagnostics.discarded_snapshots++;
        s.pending=null;s.health=e.quality;s.reconcile=true;markStale(s);return true;
      case 'snapshot_begin':
        if(s.pending){s.diagnostics.discarded_snapshots++;s.reconcile=true;markStale(s);}
        if(e.source_sequence<=s.lastSource||e.observed_at_ms<s.lastTime){
          s.pending=null;s.health='degraded';s.reconcile=true;markStale(s);return false;
        }
        s.pending={begin:e,rows:new Map(),exits:new Map(),pids:new Set(),invalid:false};return true;
      case 'process_observed': {
        const p=s.pending;
        if(!p)return false;
        if(!matching(p.begin,e)){p.invalid=true;return false;}
        const k=processKey(e,e.process);
        if(p.rows.has(k)||p.pids.has(e.process.pid)){p.invalid=true;return false;}
        p.rows.set(k,e);p.pids.add(e.process.pid);return true;
      }
      case 'process_exited': {
        const p=s.pending;if(!p)return false;
        const k=processKey(e,e.process);
        if(!matching(p.begin,e)||!p.begin.native_listing_complete||e.evidence.second_missing_sequence!==p.begin.source_sequence||p.exits.has(k)){p.invalid=true;return false;}
        p.exits.set(k,e);return true;
      }
      case 'snapshot_end': {
        const p=s.pending;s.pending=null;
        if(!p||!matching(p.begin,e)||p.begin.source_sequence!==e.source_sequence||p.begin.quality!==e.quality||p.begin.native_listing_complete!==e.native_listing_complete||p.invalid||p.rows.size!==e.row_count||p.exits.size!==e.exit_count||[...p.exits.keys()].some(k=>p.rows.has(k))||e.quality==='unavailable'&&(p.rows.size!==0||p.exits.size!==0)){
          s.diagnostics.discarded_snapshots++;s.reconcile=true;s.health='degraded';markStale(s);return false;
        }
        s.lastSource=e.source_sequence;s.lastTime=e.observed_at_ms;
        this.commit(s,p,e);return true;
      }
      default: throw new Error('UNSUPPORTED_KIND');
    }
  }
  commit(s,p,e){
    const good=e.quality==='complete';const canRetire=good&&!s.reconcile;
    s.health=good?'ready':e.quality;s.reconcile=!good;
    if(!good) markStale(s);
    const targets=new Map([...p.rows].filter(([,r])=>r.role==='target'));
    for(const [k,n] of s.nodes){
      if(n.status==='exited'||targets.has(k))continue;
      if(p.rows.has(k)){n.status='stale';n.missing_count=0;continue;}
      if(canRetire){n.missing_count++;n.status=n.missing_count>=2?'exited':'stale';if(n.status==='exited')n.exit_reason='two_complete_snapshots_missing';}
      else{n.status='stale';n.missing_count=0;}
    }
    for(const [k,row] of targets){
      const old=s.nodes.get(k);
      s.nodes.set(k,{id:k,kind:'process',harness:row.harness,process:row.process,...(row.runtime_role?{runtime_role:row.runtime_role}:{}),phase:'unknown',status:'observed',first_seen_ms:old?.first_seen_ms??e.observed_at_ms,last_seen_ms:e.observed_at_ms,missing_count:0});
    }
    // Exit evidence originates in the collector's complete native listings,
    // even if unrelated executable paths were inaccessible. Never create a node from an exit alone.
    for(const [k,ev] of p.exits){const n=s.nodes.get(k);if(!n||n.harness!==ev.harness)continue;n.status='exited';n.missing_count=2;n.exit_reason=ev.evidence.type;n.exit_evidence={...ev.evidence};n.exit_observed_ms=e.observed_at_ms;}
    for(const edge of s.edges.values()){
      if(s.nodes.get(edge.from)?.status==='exited'||s.nodes.get(edge.to)?.status==='exited')edge.status='closed';
      else if(edge.status!=='closed')edge.status='stale';
    }
    // Only current snapshot identities may establish a chain. Traverse shell ancestors,
    // never use previous snapshots, PPID-only equality, workspace or session guesses.
    for(const [to,row] of targets){
      const seen=new Set([to]),path=[to],refs=[row.evidence.ref];let nearest=null,nearestPath=null,nearestRefs=null,cur=row,invalid=false;
      while(cur.parent_process){
        const pk=processKey(cur,cur.parent_process),parent=p.rows.get(pk);
        if(seen.has(pk)||cur.parent_process.pid===cur.process.pid||cur.parent_process.start_time_us>cur.process.start_time_us){invalid=true;break;}
        if(!parent)break;
        seen.add(pk);path.push(pk);refs.push(parent.evidence.ref);
        if(nearest===null&&targets.has(pk)){nearest=pk;nearestPath=[...path];nearestRefs=[...refs];}
        cur=parent;
      }
      if(invalid||nearest===null)continue;
      const from=nearest,id=JSON.stringify(['process_ancestry',from,to]);
      const old=s.edges.get(id);
      s.edges.set(id,{id,from,to,kind:'process_ancestry',confidence:'confirmed',status:'observed',evidence_refs:nearestRefs,os_path:nearestPath,first_seen_ms:old?.first_seen_ms??e.observed_at_ms,last_seen_ms:e.observed_at_ms});
    }
  }
  finishReplay(){
    for(const s of this.streams.values()) if(s.pending){s.diagnostics.discarded_snapshots++;s.pending=null;s.reconcile=true;s.health='degraded';markStale(s);}
  }
  disconnect(){
    for(const s of this.streams.values()){
      if(s.pending)s.diagnostics.discarded_snapshots++;
      s.pending=null;s.reconcile=true;s.health='unavailable';markStale(s);
    }
  }
  snapshot(){
    return [...this.streams.values()].map(s=>({context:{...s.context},health:s.health,collector_instance_id:s.instance,sequence:s.sequence,diagnostics:{...s.diagnostics},nodes:[...s.nodes.values()].map(n=>structuredClone(n)),edges:[...s.edges.values()].map(e=>structuredClone(e)),capabilities:{process_discovery:'offline_replay',session_discovery:'not_implemented',session_binding:'not_implemented',semantic_delegation:'not_implemented',process_exit:'native_absence_evidence_or_complete_snapshot_reconciliation',activity:'unknown'}}));
  }
}
