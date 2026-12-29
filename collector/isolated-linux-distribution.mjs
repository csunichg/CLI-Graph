// Packaged Codex-only native session core; optional installed DSH native
// companion. No shared multi-provider session binary, arbitrary plugin, network
// installation, or automatic enabling. Process and session children isolated.
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {root,Feed} from './feed.mjs';
import {ModularLinuxLive} from './modular-linux.mjs';
import {ModularSessionFeed} from './modular-session-feed.mjs';
import {PartitionedSessionFeed} from './partitioned-session-feed.mjs';
import {NativeSessionStore} from '../modules/native-session-store.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
export class IsolatedLinuxDistribution{
 constructor({dlcs=[],codexEnabled=true,sessionDlcs=[],sessionModules=null,projectSalt=null,cycleSeconds=120}={}){
  if(process.platform!=='linux'||process.arch!=='x64')throw Error('LINUX_X64_PREVIEW_ONLY');
  if(!Array.isArray(sessionDlcs)||new Set(sessionDlcs).size!==sessionDlcs.length||sessionDlcs.length>3||sessionDlcs.some(h=>!['dsh','kimi-code','minimax-code'].includes(h)||!dlcs.includes(h))||!Number.isInteger(cycleSeconds)||cycleSeconds<3||cycleSeconds>120)throw Error('INVALID_NATIVE_SESSION_SELECTION');
  if(projectSalt!==null&&(typeof projectSalt!=='string'||!/^[a-f0-9]{64}$/.test(projectSalt)))throw Error('INVALID_PROJECT_SALT');
  this.process=new ModularLinuxLive({dlcs,codexEnabled,installedOnly:true,cycleSeconds});
  this.store=new NativeSessionStore(root);this.log=new DiagnosticLog();if(sessionModules!==null&&!Array.isArray(sessionModules))throw Error('INVALID_NATIVE_SESSION_SELECTION');const available=[...(codexEnabled?['codex']:[]),...sessionDlcs];this.selected=sessionModules===null?[...available]:[...sessionModules];if(!this.selected.length||new Set(this.selected).size!==this.selected.length||this.selected.some(h=>!available.includes(h)))throw Error('INVALID_NATIVE_SESSION_SELECTION');this.statuses=new Map();this.running=false;
  const split=this.selected.length>1,identity=projectSalt?'device_local':'service_run';
  this.sessions=split?new PartitionedSessionFeed(this.selected,this.selected.map(id=>({id,modules:[id]})),{projectIdentityScope:identity}):new ModularSessionFeed(this.selected,{projectIdentityScope:identity,standaloneDlc:this.selected[0]!=='codex'});
  const publicEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TZ'].includes(k)));
  const secrets={AI_CLI_GRAPH_SESSION_SALT:randomBytes(32).toString('hex'),...(projectSalt?{AI_CLI_GRAPH_PROJECT_SALT:projectSalt}:{})};
  this.feeds=new Map(this.selected.map(id=>{
   const exe=id==='codex'?path.join(root,'build','codex-linux-session-adapter'):this.store.target(id);
   const vars=({codex:['CODEX_HOME'],dsh:['DSH_HOME'],'kimi-code':['KIMI_CODE_HOME'],'minimax-code':['MINIMAX_DATA_DIR','MAVIS_DATA_DIR']})[id];
   const env={...publicEnv,...Object.fromEntries(vars.filter(k=>process.env[k]).map(k=>[k,process.env[k]])),...secrets};
   const onLost=()=>{if(split)this.sessions.disconnect(id);else this.sessions.disconnect();if(this.running)this.log.add('collector_connection_lost',{module_id:id});};
   const beforeLaunch=()=>{
    try{const verified=id==='codex'?this.store.verifyBuiltin():this.store.verifyInstalled(id);
     if(verified!==exe)throw Error('UNEXPECTED_NATIVE_ENTRYPOINT');this.statuses.set(id,'enabled_verified');
    }catch(e){this.statuses.set(id,id==='codex'?'corrupt_or_unsafe':this.store.status(id).state);this.log.add(this.statuses.get(id)==='not_installed'?'module_not_installed':'event_rejected',{module_id:id});throw e;}
   };
   return [id,new Feed({exe,dll:null,args:['--watch',String(cycleSeconds)],env,beforeLaunch,onMessage:raw=>{try{if(split)this.sessions.apply(id,raw);else this.sessions.apply(raw);}catch(e){this.log.add('event_rejected',{module_id:id});throw e;}},onLost})];
  }));
 }
 clearDiagnostics(){this.log.clear();this.process.clearDiagnostics();}
 start(){this.running=true;this.process.start();for(const feed of this.feeds.values())feed.start();}
 stop(){this.running=false;this.process.stop();for(const feed of this.feeds.values())feed.stop();}
 snapshot(){
  const s=this.process.snapshot(),own=this.log.preview(),up=s.diagnostic_log;
  return {...s,distribution_mode:'verified_local_native_session_preview',
   module_catalog:s.module_catalog.map(m=>{
    const selected=this.selected.includes(m.id),status=selected?(this.statuses.get(m.id)||'starting'):['dsh','kimi-code','minimax-code'].includes(m.id)?'not_requested':undefined;
    return {...m,...(status?{session_module_status:status}:{}),capabilities:status==='enabled_verified'?[...m.capabilities,'session_observation']:m.capabilities};
   }),
   session_feed:this.sessions.snapshot(),usage_summary:this.sessions.usageSummary,
   task_observation:{...this.sessions.taskObservation,evidence_class:'runtime_metadata'},
   diagnostics:{...s.diagnostics,session_partitions:[...this.feeds].map(([id,f])=>({id,...f.diagnostics()}))},
   diagnostic_log:{retention:'memory_only',dropped:(up?.dropped||0)+own.dropped,rejected:(up?.rejected||0)+own.rejected,entries:[...(up?.entries||[]),...own.entries].sort((a,b)=>a.last_ms-b.last_ms).slice(-500)}};
 }
}
