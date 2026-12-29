// Opt-in Windows developer path, intentionally separate from the already
// verified WindowsLive collector. Controlled native Windows fixture smoke verified.
import fs from 'node:fs';
import path from 'node:path';
import {Feed,root} from './feed.mjs';
import {platformIdentity} from './windows-identity.mjs';
import {DeclarativeModuleStore} from '../modules/module-store.mjs';
import {randomBytes} from 'node:crypto';
import {ModularSessionFeed} from './modular-session-feed.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
import {ProcessResourceLedger} from '../telemetry/process-resources.mjs';
import {ModularSnapshotAdapter} from './modular-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {nativeProcessPlan} from '../modules/native-process-plan.mjs';
export class ModularWindowsLive {
 constructor({dlcs=[],codexEnabled=true,cycleSeconds=120,sessionEnabled=false,projectSalt=null,fixtureHome=null,fixtureDayStart=null,installedOnly=false}={}){
  if(process.platform!=='win32'||!['x64','arm64'].includes(process.arch))throw Error('WINDOWS_NATIVE_ONLY');
  if(!Number.isInteger(cycleSeconds)||cycleSeconds<3||cycleSeconds>120)throw Error('INVALID_CYCLE_SECONDS');
  this.identity=platformIdentity();this.started=Date.now();this.store=installedOnly===true?new DeclarativeModuleStore(path.join(root,'data','modules'),{index:JSON.parse(fs.readFileSync(new URL('../modules/release-index-windows-v1.json',import.meta.url),'utf8'))}):null;this.plan=nativeProcessPlan({dlcs,codexEnabled,platform:'win32',loadDlc:this.store?id=>this.store.read(id).discovery:null});if(this.store)this.plan.catalog=this.plan.catalog.map(m=>m.kind==='builtin'?{...m,status:m.enabled?'builtin':'disabled'}:{...m,status:m.enabled?'enabled_installed':this.store.status(m.id).state});if(this.store&&sessionEnabled)throw Error('SHARED_SESSION_NOT_PACKAGED');this.graph=new ReplayGraph();this.resources=new ProcessResourceLedger();this.log=new DiagnosticLog();this.running=false;this.lost=false;this.partial=false;
  this.adapter=this.plan.enabled.length?new ModularSnapshotAdapter({...this.identity,source:'cli-graph-windows-modular',enabledModules:this.plan.enabled}):null;
  const dll=path.join(root,'build','modular-windows-probe','ModularWindowsProbe.dll');
  const portable=path.join(root,'tools','dotnet10','dotnet.exe');
  if(this.plan.enabled.length&&!fs.existsSync(dll))throw Error('BUILD_MODULAR_WINDOWS_PROBE_FIRST');
  const exe=fs.existsSync(portable)?portable:'dotnet.exe';
  const allowed=new Set(['PATH','SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT','PROCESSOR_ARCHITECTURE','TEMP','TMP','LOCALAPPDATA','APPDATA','PROGRAMFILES','PROGRAMFILES(X86)','USERPROFILE','DOTNET_ROOT']);
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.has(k.toUpperCase()))),DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1'};
  if(projectSalt!==null&&(!sessionEnabled||typeof projectSalt!=='string'||!/^[a-f0-9]{64}$/.test(projectSalt)))throw Error('INVALID_PROJECT_SALT');
  if(fixtureHome!==null&&(!sessionEnabled||!Number.isSafeInteger(fixtureDayStart)||fixtureDayStart<1))throw Error('INVALID_FIXTURE_HOME'); if(fixtureHome===null&&fixtureDayStart!==null)throw Error('INVALID_FIXTURE_DAY'); this.fixture=fixtureHome!==null; this.sessionEnabled=sessionEnabled===true;if(this.sessionEnabled&&!codexEnabled)throw Error('USE_ISOLATED_SESSION_MODULES');this.sessions=this.sessionEnabled?new ModularSessionFeed(this.plan.enabled,{projectIdentityScope:projectSalt?'device_local':'service_run'}):null;
  this.feed=this.adapter?new Feed({exe,dll,args:['--watch',String(cycleSeconds),...this.plan.arguments],env,onMessage:raw=>{
   try{const events=this.adapter.convert(raw);for(const e of events)this.graph.apply(e);this.resources.apply(raw,events);this.prune();}
   catch(e){this.log.add('event_rejected');throw e;}
   if(this.lost){this.log.add('collector_reconnected');this.lost=false;}
   const degraded=raw.classification_degraded===true||raw.native_listing_complete!==true;if(degraded&&!this.partial)this.log.add('observation_partial');this.partial=degraded;
  },onLost:()=>{if(this.running&&!this.lost){this.log.add('collector_connection_lost');this.lost=true;}this.graph.disconnect();this.resources.disconnect();}}):null;
  if(this.sessionEnabled){
   const sessionDll=path.join(root,'build','modular-windows-session','ModularWindowsSessionProbe.dll');
   if(!fs.existsSync(sessionDll))throw Error('BUILD_MODULAR_WINDOWS_SESSION_FIRST');
   const names=['CODEX_HOME'];if(this.plan.enabled.includes('dsh'))names.push('DSH_HOME');if(this.plan.enabled.includes('kimi-code'))names.push('KIMI_CODE_HOME');if(this.plan.enabled.includes('minimax-code'))names.push('MINIMAX_DATA_DIR','MAVIS_DATA_DIR');
   let localEnv={...env,...Object.fromEntries(Object.entries(process.env).filter(([k])=>names.includes(k.toUpperCase()))),AI_CLI_GRAPH_SESSION_SALT:randomBytes(32).toString('hex'),...(projectSalt?{AI_CLI_GRAPH_PROJECT_SALT:projectSalt}:{})};
   const args=['--watch',String(cycleSeconds),...this.plan.enabled.flatMap(h=>['--module',h])];
   if(this.fixture){
    const chosen=fs.realpathSync(fixtureHome),base=fs.realpathSync(path.join(root,'build'));
    if(!chosen.toLowerCase().startsWith(base.toLowerCase()+path.sep)||!fs.statSync(chosen).isDirectory())throw Error('INVALID_FIXTURE_HOME');
    for(const k of names)for(const actual of Object.keys(localEnv))if(actual.toUpperCase()===k)delete localEnv[actual];
    for(const k of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','DOTNET_CLI_HOME'])localEnv[k]=chosen;
    args.push('--fixture-home',chosen,'--fixture-day-start',String(fixtureDayStart));
   }
   this.sessionFeed=new Feed({exe,dll:sessionDll,startupTimeoutMs:120000,args,env:localEnv,onMessage:raw=>{try{this.sessions.apply(raw);}catch(e){this.log.add('event_rejected');throw e;}},onLost:()=>this.sessions.disconnect()});
  }
 }
 clearDiagnostics(){this.log.clear();}
 start(){this.running=true;if(this.feed){this.log.add('collector_start');this.feed.start();}this.sessionFeed?.start();}
 stop(){this.running=false;this.feed?.stop();this.resources.disconnect();this.sessionFeed?.stop();if(this.feed)this.log.add('collector_stop');}
 prune(){const now=Date.now();for(const s of this.graph.streams.values()){const inactive=[...s.nodes.values()].filter(n=>n.status!=='observed').sort((a,b)=>b.last_seen_ms-a.last_seen_ms);for(const [i,n] of inactive.entries())if(i>=500||now-n.last_seen_ms>600000)s.nodes.delete(n.id);for(const [id,e] of s.edges)if(!s.nodes.has(e.from)||!s.nodes.has(e.to))s.edges.delete(id);if(s.retired.size>64)s.retired.delete(s.retired.values().next().value);}if(this.adapter?.retired.size>64)this.adapter.retired.delete(this.adapter.retired.values().next().value);}
 snapshot(){return {schema_version:1,mode:'live_windows',distribution_mode:this.store?'verified_windows_process_preview':'modular_development',module_catalog:this.plan.catalog.map(m=>this.sessionEnabled&&m.enabled?{...m,capabilities:[...m.capabilities,'session_observation']}:m),timestamp_ms:Date.now(),started_at_ms:this.started,identity_quality:this.identity.boot_identity,process_streams:this.graph.snapshot(),resource_summary:this.resources.snapshot(),session_feed:this.sessionEnabled?this.sessions.snapshot():{health:'disabled',nodes:[],process_binding:'unknown',semantic_delegation:'not_implemented',reason:'windows_sessions_opt_in'},diagnostics:{process:this.feed?.diagnostics()??null,session:this.sessionFeed?.diagnostics()??null},usage_summary:this.sessionEnabled?this.sessions.usageSummary:null,task_observation:this.sessionEnabled?{...this.sessions.taskObservation,evidence_class:this.fixture?'public_fixture':'runtime_metadata'}:null,diagnostic_log:this.log.preview(),limits:{inactive_processes:500,inactive_sessions:200,inactive_retention_ms:600000},semantic_delegation:'not_implemented'};}
}
