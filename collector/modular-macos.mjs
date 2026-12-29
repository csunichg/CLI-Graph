import {Worker} from 'node:worker_threads';
import os from 'node:os';
import {ModularSessionFeed} from './modular-session-feed.mjs';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {Feed,root} from './feed.mjs';
import {ModularSnapshotAdapter} from './modular-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';

const source='cli-graph-macos-modular';

export class MacProcessLive {
  constructor({detailed=false,home,codexEnabled=true}={}){
    if(detailed&&!codexEnabled)throw Error('INVALID_MAC_SCOPE');
    this.codexEnabled=codexEnabled;
    this.log=new DiagnosticLog();
    if(!codexEnabled)return;
    if(detailed){
      this.home=home??process.env.CODEX_HOME??path.join(os.homedir(),'.codex');
      if(!path.isAbsolute(this.home))throw Error('INVALID_CODEX_HOME');
      this.sessions=new ModularSessionFeed(['codex']);
    }
    const exe=path.join(root,'build','macos-process-exporter');
    if(process.platform!=='darwin') throw Error('MACOS_ONLY');
    if(!existsSync(exe)) throw Error('BUILD_MACOS_PROBE_FIRST');
    this.graph=new ReplayGraph();
    this.adapter=new ModularSnapshotAdapter({source,host_id:'h-'+randomUUID(),boot_id:'b-'+randomUUID()});
    this.feed=new Feed({exe,args:[],env:{},
      beforeLaunch:()=>{this.instance=randomUUID();this.sequence=0;},
      onMessage:raw=>this.accept(raw),
      onLost:()=>this.graph.disconnect()});
  }
  accept({rows,exits,partial}){
    const pos=n=>Number.isSafeInteger(n)&&n>0;
    if(!Array.isArray(rows)||rows.length>10000||!Array.isArray(exits)||exits.length>10000||typeof partial!=='boolean'||
      rows.some(r=>!Array.isArray(r)||![3,5].includes(r.length)||!pos(r[0])||!pos(r[1])||typeof r[2]!=='boolean'||r.length===5&&(!pos(r[3])||!pos(r[4])))||
      exits.some(r=>!Array.isArray(r)||r.length!==2||!pos(r[0])||!pos(r[1])))throw Error('INVALID_MAC_SNAPSHOT');
    const sequence=++this.sequence;
    const snapshot={
      kind:'p0_process_snapshot',source,scope:'module-scoped-v1',enabled_modules:['codex'],
      collector_instance_id:this.instance,snapshot_id:this.instance+'-'+sequence,
      sequence,observed_at_ms:Date.now(),quality:'complete_os_listing',
      native_listing_complete:true,classification_degraded:partial,
      rows:rows.map(([pid,start_time_us,target,parent_pid=null,parent_start_time_us=null])=>({
        pid,start_time_us,parent_pid,parent_start_time_us,role:target?'target':'ancestor',
        harness:target?'codex':null
      })),
      exit_evidence:exits.map(([pid,start_time_us])=>({pid,start_time_us,harness:'codex',
        evidence:'two_complete_native_listings_missing',first_missing_sequence:sequence-1,
        second_missing_sequence:sequence}))
    };
    for(const event of this.adapter.convert(snapshot)) this.graph.apply(event);
    if(partial&&!this.partial) this.log.add('observation_partial');
    this.partial=partial;
    for(const stream of this.graph.streams.values()){
      const inactive=[...stream.nodes.values()].filter(n=>n.status!=='observed').sort((a,b)=>b.last_seen_ms-a.last_seen_ms);
      inactive.forEach((n,i)=>{if(i>=500||Date.now()-n.last_seen_ms>600000)stream.nodes.delete(n.id);});
      for(const [id,e] of stream.edges) if(!stream.nodes.has(e.from)||!stream.nodes.has(e.to))stream.edges.delete(id);
      if(stream.retired.size>64)stream.retired.delete(stream.retired.values().next().value);
    }
    if(this.adapter.retired.size>64)this.adapter.retired.delete(this.adapter.retired.values().next().value);
  }
  start(){
    this.started=Date.now();
    if(this.sessions){
      const worker=new Worker(new URL('./macos/sessions.mjs',import.meta.url),{
        env:{},execArgv:[],workerData:{codexHome:path.resolve(this.home)},
        resourceLimits:{maxOldGenerationSizeMb:128}
      });
      this.worker=worker;
      worker.on('message',sample=>{
        if(this.worker!==worker)return;
        try{
          this.sessions.apply(sample);
          if(sample.usage_truncated&&!this.truncated)this.log.add('usage_partial');
          this.truncated=sample.usage_truncated;
        }catch{this.sessions.disconnect();this.log.add('event_rejected');}
      });
      worker.on('error',()=>{if(this.worker===worker)this.log.add('collector_connection_lost');});
      worker.on('exit',()=>{if(this.worker===worker)this.sessions.disconnect();});
    }
    this.feed?.start();this.log.add('collector_start');
  }
  stop(){
    const worker=this.worker;this.worker=null;
    worker?.terminate();this.sessions?.disconnect();
    this.feed?.stop();this.log.add('collector_stop');
  }
  clearDiagnostics(){this.log.clear();}
  snapshot(){
    return {schema_version:1,mode:'live_macos',timestamp_ms:Date.now(),started_at_ms:this.started,
      identity_quality:'isolated_service_run',process_streams:this.graph?.snapshot()??[],
      module_catalog:[{id:'codex',display_name:'Codex',kind:'builtin',status:'builtin',enabled:this.codexEnabled,capabilities:this.sessions?['process_discovery','session_observation']:['process_discovery']}],
      session_feed:this.sessions?.snapshot()??{health:'disabled',nodes:[],process_binding:'unknown',semantic_delegation:'not_implemented'},
      diagnostics:{process:this.feed?.diagnostics()??null,session:this.sessions?{received:this.sessions.sequence,last_received_ms:this.sessions.last}:null},diagnostic_log:this.log.preview(),
      usage_summary:this.sessions?.usageSummary??null,
      task_observation:this.sessions?{...this.sessions.taskObservation,evidence_class:'runtime_metadata'}:null,semantic_delegation:'not_implemented'};
  }
}
