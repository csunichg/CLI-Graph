import { assertEvent } from '../protocol/validate.mjs';
const allowed = new Set(['codex','dsh','kimi-code','minimax-code']);
const integer = n => Number.isSafeInteger(n) && n > 0;
const token = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(s);
const identity = (pid,start) => integer(pid)&&integer(start) ? {pid,start_time_us:start}:null;
export class ModularSnapshotAdapter {
  constructor({host_id,boot_id,evidence_class='real_os_snapshot',enabledModules=['codex'],source='cli-graph-linux-modular'}) {
    if(!token(host_id)||!token(boot_id)||!['real_os_snapshot','synthetic'].includes(evidence_class)) throw new Error('INVALID_REPLAY_CONTEXT');
    if(!Array.isArray(enabledModules)||enabledModules.length===0||new Set(enabledModules).size!==enabledModules.length||enabledModules.some(h=>!allowed.has(h)))throw new Error('INVALID_MODULES');
    this.modules=[...enabledModules].sort();this.harnesses=new Set(this.modules);if(!['cli-graph-linux-modular','cli-graph-windows-modular','cli-graph-macos-modular'].includes(source))throw Error('UNSUPPORTED_PROBE_SOURCE');if(source==='cli-graph-macos-modular'&&this.modules.some(h=>h!=='codex'))throw Error('INVALID_MAC_MODULES');this.source=source;this.context={host_id,boot_id,evidence_class};
    this.instance=null; this.retired=new Set(); this.lastSource=0; this.sequence=0; this.lastTime=0;
  }
  convert(s) {
    if(!s||s.kind!=='p0_process_snapshot'||!token(s.collector_instance_id)||!integer(s.sequence)) throw new Error('INVALID_PROBE_ENVELOPE');
    if(s.scope!=='module-scoped-v1'||!Array.isArray(s.enabled_modules)||JSON.stringify(s.enabled_modules)!==JSON.stringify(this.modules))throw new Error('UNEXPECTED_MODULE_SCOPE');
    if(s.source!==this.source) throw new Error('UNSUPPORTED_PROBE_SOURCE');
    const id=s.collector_instance_id;
    if(this.retired.has(id)) return [];
    if(id!==this.instance) {
      if(this.instance!==null) this.retired.add(this.instance);
      this.instance=id;this.lastSource=0;this.sequence=0;this.lastTime=0;
    }
    if(s.sequence<=this.lastSource) return [];
    const gap=this.lastSource!==0 && s.sequence!==this.lastSource+1;
    if(s.quality!=='unavailable'&&(!integer(s.observed_at_ms)||!Array.isArray(s.rows)||s.scope!=='module-scoped-v1'||!token(s.snapshot_id))) throw new Error('INVALID_PROBE_SNAPSHOT');
    const snapshot_id=token(s.snapshot_id)?s.snapshot_id:id+'-'+s.sequence;
    const observed_at_ms=integer(s.observed_at_ms)?s.observed_at_ms:this.lastTime;
    const base={schema_version:1,collector_instance_id:id,snapshot_id,observed_at_ms,...this.context,
      source:this.context.evidence_class==='synthetic'?'synthetic-p0':this.source,scope:'module-scoped-v1'};
    const make=(kind,extra)=>{const sequence=++this.sequence;return assertEvent({...base,event_id:id+':'+sequence,sequence,kind,...extra});};
    const result=[];
    if(gap) result.push(make('collector_health',{quality:'degraded',reason:'source_gap'}));
    const native_listing_complete=s.quality==='complete_os_listing'&&(s.native_listing_complete===true||s.native_listing_complete===undefined);
    let quality=s.quality==='unavailable'?'unavailable':s.quality==='complete_os_listing'&&s.classification_degraded===false?'complete':'degraded';
    if((gap||!native_listing_complete)&&quality==='complete') quality='degraded';
    const rows=[],seen=new Set(),pidCounts=new Map();
    if(quality!=='unavailable') for(const row of s.rows){if(row&&integer(row.pid))pidCounts.set(row.pid,(pidCounts.get(row.pid)??0)+1);}
    if(quality!=='unavailable') for(const row of s.rows){
      if(!row||typeof row!=='object'){quality='degraded';continue;}
      const process=identity(row.pid,row.start_time_us);
      const validRole=(row.role==='target'&&this.harnesses.has(row.harness))||(row.role==='ancestor'&&row.harness===null);
      if(!process||!validRole||seen.has(row.pid+':'+row.start_time_us)||pidCounts.get(row.pid)!==1){quality='degraded';continue;}
      seen.add(row.pid+':'+row.start_time_us);
      let parent_process=identity(row.parent_pid,row.parent_start_time_us);
      if((row.parent_pid!==null||row.parent_start_time_us!==null)&&!parent_process) quality='degraded';
      if(parent_process&&(parent_process.pid===process.pid||parent_process.start_time_us>process.start_time_us)){quality='degraded';parent_process=null;}
      const role=row.runtime_role;
      const roleOk=role==null||row.harness==='codex'&&row.role==='target'&&['codex_launcher','codex_native','codex_app_server','codex_exec','codex_desktop'].includes(role);
      if(!roleOk) quality='degraded';
      rows.push({process,parent_process,role:row.role,harness:row.harness,phase:'unknown',...(roleOk&&role!=null?{runtime_role:role}:{})});
    }
    const exits=[],exitKeys=new Set();
    if(s.exit_evidence!==undefined&&!Array.isArray(s.exit_evidence)) quality=quality==='unavailable'?'unavailable':'degraded';
    if(s.exit_evidence?.length&&s.native_listing_complete!==true) quality=quality==='unavailable'?'unavailable':'degraded';
    const rawPresence=new Set(Array.isArray(s.rows)?s.rows.filter(r=>r&&identity(r.pid,r.start_time_us)).map(r=>r.pid+':'+r.start_time_us):[]);
    if(native_listing_complete&&s.native_listing_complete===true&&Array.isArray(s.exit_evidence))for(const ev of s.exit_evidence){
      const process=ev&&identity(ev.pid,ev.start_time_us), key=process?process.pid+':'+process.start_time_us:null;
      if(!process||!this.harnesses.has(ev.harness)||ev.evidence!=='two_complete_native_listings_missing'||ev.first_missing_sequence!==s.sequence-1||ev.first_missing_sequence<1||ev.second_missing_sequence!==s.sequence||rawPresence.has(key)||exitKeys.has(key)){quality='degraded';continue;}
      exitKeys.add(key);exits.push({process,harness:ev.harness,evidence:{type:'native_listing_absence',ref:snapshot_id+':exit:'+process.pid,first_missing_sequence:ev.first_missing_sequence,second_missing_sequence:ev.second_missing_sequence}});
    }
    if(quality==='unavailable') result.push(make('collector_health',{quality:'unavailable',reason:'source_unavailable'}));
    result.push(make('snapshot_begin',{quality,native_listing_complete,source_sequence:s.sequence}));
    for(const row of rows) result.push(make('process_observed',{...row,evidence:{type:'os_process_snapshot',ref:snapshot_id+':'+row.process.pid}}));
    for(const exit of exits) result.push(make('process_exited',exit));
    result.push(make('snapshot_end',{quality,native_listing_complete,source_sequence:s.sequence,row_count:rows.length,exit_count:exits.length}));
    this.lastSource=s.sequence; this.lastTime=observed_at_ms;
    return result;
  }
}
