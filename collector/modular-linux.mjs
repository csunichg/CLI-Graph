import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {Feed,root} from './feed.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
import {ProcessResourceLedger} from '../telemetry/process-resources.mjs';
import {PartitionedSessionFeed} from './partitioned-session-feed.mjs';
import {ModularSessionFeed} from './modular-session-feed.mjs';
import {ModularSnapshotAdapter} from './modular-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {nativeProcessPlan} from '../modules/native-process-plan.mjs';
import {DeclarativeModuleStore} from '../modules/module-store.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,32);
function linuxIdentity(){
 if(process.platform!=='linux')throw Error('LINUX_NATIVE_ONLY');
 const host_id='h-'+hash(os.hostname()+'\0'+os.userInfo().username);
 try{const boot=fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim();if(!/^[a-f0-9-]{36}$/.test(boot))throw Error();return {host_id,boot_id:'b-'+hash(boot),boot_identity:'linux_boot_id'};}
 catch{return {host_id,boot_id:'unverified-'+randomUUID(),boot_identity:'isolated_service_run'};}
}
export class ModularLinuxLive {
 constructor({dlcs=[],codexEnabled=true,cycleSeconds=120,sessionEnabled=false,fixtureHome=null,fixtureDayStart=null,installedOnly=false,moduleStoreRoot=null,projectSalt=null,independentDsh=false}={}){
  if(!Number.isInteger(cycleSeconds)||cycleSeconds<3||cycleSeconds>120)throw Error('INVALID_CYCLE_SECONDS');
  this.identity=linuxIdentity();this.started=Date.now();this.installedOnly=installedOnly===true;if(this.installedOnly&&sessionEnabled)throw Error('MODULAR_DISTRIBUTION_SESSIONS_NOT_PACKAGED');this.store=this.installedOnly?new DeclarativeModuleStore(moduleStoreRoot||path.join(root,'data','modules')):null;this.plan=nativeProcessPlan({dlcs,codexEnabled,loadDlc:this.store?id=>this.store.read(id).discovery:null});if(this.store)this.plan.catalog=this.plan.catalog.map(m=>m.kind==='builtin'?{...m,status:m.enabled?'builtin':'disabled'}:{...m,status:m.enabled?'enabled_installed':this.store.status(m.id).state});this.graph=new ReplayGraph();this.resources=new ProcessResourceLedger();this.log=new DiagnosticLog();this.running=false;this.lost=false;this.partial=false;
  this.adapter=this.plan.enabled.length?new ModularSnapshotAdapter({...this.identity,enabledModules:this.plan.enabled}):null;
  const exe=path.join(root,'build','modular-linux-process-exporter');if(this.plan.enabled.length&&!fs.existsSync(exe))throw Error('BUILD_MODULAR_LINUX_PROBE_FIRST');
  // No session directories, credentials, model configs, or current user
  // prompts in the native process collector environment.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','LANG','LC_ALL','TZ'].includes(k)));
  this.feed=this.adapter?new Feed({exe,dll:null,args:['--watch',String(cycleSeconds),...this.plan.arguments],env,onMessage:raw=>{
   try{const events=this.adapter.convert(raw);for(const e of events)this.graph.apply(e);this.resources.apply(raw,events);this.prune();}
   catch(e){this.log.add('event_rejected');throw e;}
   if(this.lost){this.log.add('collector_reconnected');this.lost=false;}
   const degraded=raw.classification_degraded===true||raw.native_listing_complete!==true;
   if(degraded&&!this.partial)this.log.add('observation_partial');this.partial=degraded;
  },onLost:()=>{if(this.running&&!this.lost){this.log.add('collector_connection_lost');this.lost=true;}this.graph.disconnect();this.resources.disconnect();}}):null;
  if(projectSalt!==null&&(!sessionEnabled||this.installedOnly||typeof projectSalt!=='string'||!/^[a-f0-9]{64}$/.test(projectSalt)))throw Error('INVALID_PROJECT_SALT');
  if(independentDsh&&(!sessionEnabled||this.installedOnly||!this.plan.enabled.includes('dsh')))throw Error('INVALID_INDEPENDENT_DSH_OPTIONS');
  this.independentDsh=independentDsh===true;this.sessionEnabled=sessionEnabled;this.sessionFixture=fixtureHome!==null;const projectIdentityScope=projectSalt?'device_local':'service_run',baseModules=this.independentDsh?this.plan.enabled.filter(h=>h!=='dsh'):this.plan.enabled;
  if(sessionEnabled&&!codexEnabled)throw Error('USE_ISOLATED_SESSION_MODULES');
  this.sessions=!sessionEnabled?null:this.independentDsh?new PartitionedSessionFeed(this.plan.enabled,[{id:'base',modules:baseModules},{id:'dsh',modules:['dsh']}],{projectIdentityScope}):new ModularSessionFeed(this.plan.enabled,{projectIdentityScope});
  if(sessionEnabled){
   const sessionExe=path.join(root,'build','modular-linux-session-exporter');if(!fs.existsSync(sessionExe))throw Error('BUILD_MODULAR_LINUX_SESSION_FIRST');
   const allowed=['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TZ'];
   if(this.plan.enabled.includes('codex'))allowed.push('CODEX_HOME');
   if(this.plan.enabled.includes('dsh'))allowed.push('DSH_HOME');
   if(this.plan.enabled.includes('kimi-code'))allowed.push('KIMI_CODE_HOME');
   if(this.plan.enabled.includes('minimax-code'))allowed.push('MINIMAX_DATA_DIR');
   let sessionEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.includes(k)));
   if(fixtureHome!==null){ // public fixtures only; no real user data during cloud tests
    const p=fs.realpathSync(fixtureHome),base=fs.realpathSync(path.join(root,'build'));
    if(!p.startsWith(base+path.sep)||!fs.statSync(p).isDirectory())throw Error('INVALID_FIXTURE_HOME');
    sessionEnv={PATH:process.env.PATH,HOME:p,USER:'graph-fixture',LANG:'C',LC_ALL:'C',TZ:'UTC'};
    if(this.plan.enabled.includes('codex'))sessionEnv.CODEX_HOME=path.join(p,'.codex');
    if(this.plan.enabled.includes('dsh'))sessionEnv.DSH_HOME=path.join(p,'.dsh');
    if(this.plan.enabled.includes('kimi-code'))sessionEnv.KIMI_CODE_HOME=path.join(p,'.kimi-code');
    if(this.plan.enabled.includes('minimax-code'))sessionEnv.MINIMAX_DATA_DIR=path.join(p,'.minimax');
   }
   const args=['--watch',String(cycleSeconds),...baseModules.flatMap(h=>['--module',h])];
   if(fixtureDayStart!==null){if(!fixtureHome||!Number.isSafeInteger(fixtureDayStart)||fixtureDayStart<1)throw Error('INVALID_FIXTURE_DAY');args.push('--fixture-day-start',String(fixtureDayStart));}
   const secrets={AI_CLI_GRAPH_SESSION_SALT:randomBytes(32).toString('hex'),...(projectSalt?{AI_CLI_GRAPH_PROJECT_SALT:projectSalt}:{})};
   const baseEnv={...sessionEnv,...secrets};if(this.independentDsh)delete baseEnv.DSH_HOME;
   this.sessionFeed=new Feed({exe:sessionExe,dll:null,args,env:baseEnv,onMessage:raw=>{try{if(this.independentDsh)this.sessions.apply('base',raw);else this.sessions.apply(raw);}catch(e){this.log.add('event_rejected');throw e;}},onLost:()=>{if(this.independentDsh)this.sessions.disconnect('base');else this.sessions.disconnect();}});
   if(this.independentDsh){
    const dshExe=path.join(root,'build','dsh-linux-session-adapter');if(!fs.existsSync(dshExe))throw Error('BUILD_DSH_SESSION_ADAPTER_FIRST');
    const dshEnv=Object.fromEntries(Object.entries(sessionEnv).filter(([k])=>['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TZ','DSH_HOME'].includes(k)));
    this.dshSessionFeed=new Feed({exe:dshExe,dll:null,args:['--watch',String(cycleSeconds)],env:{...dshEnv,...secrets},onMessage:raw=>{try{this.sessions.apply('dsh',raw);}catch(e){this.log.add('event_rejected');throw e;}},onLost:()=>this.sessions.disconnect('dsh')});
   }
  }
 }
 clearDiagnostics(){this.log.clear();}
 start(){this.running=true;if(this.feed){this.log.add('collector_start');this.feed.start();}this.sessionFeed?.start();this.dshSessionFeed?.start();}
 stop(){this.running=false;this.feed?.stop();this.resources.disconnect();this.sessionFeed?.stop();this.dshSessionFeed?.stop();if(this.feed)this.log.add('collector_stop');}
 prune(){const now=Date.now();for(const s of this.graph.streams.values()){const inactive=[...s.nodes.values()].filter(n=>n.status!=='observed').sort((a,b)=>b.last_seen_ms-a.last_seen_ms);for(const [i,n] of inactive.entries())if(i>=500||now-n.last_seen_ms>600000)s.nodes.delete(n.id);for(const [id,e] of s.edges)if(!s.nodes.has(e.from)||!s.nodes.has(e.to))s.edges.delete(id);if(s.retired.size>64)s.retired.delete(s.retired.values().next().value);}if(this.adapter?.retired.size>64)this.adapter.retired.delete(this.adapter.retired.values().next().value);}
 snapshot(){return {schema_version:1,mode:'live_linux',distribution_mode:this.installedOnly?'verified_local_dlc_preview':'modular_development',module_catalog:this.plan.catalog.map(m=>this.sessionEnabled&&m.enabled?{...m,capabilities:[...m.capabilities,'session_observation']}:m),timestamp_ms:Date.now(),started_at_ms:this.started,identity_quality:this.identity.boot_identity,process_streams:this.graph.snapshot(),resource_summary:this.resources.snapshot(),session_feed:this.sessionEnabled?this.sessions.snapshot():{health:'disabled',nodes:[],process_binding:'unknown',semantic_delegation:'not_implemented',reason:'linux_sessions_opt_in'},diagnostics:{process:this.feed?.diagnostics()??null,session:this.sessionFeed?.diagnostics()??null,...(this.independentDsh?{dsh_session:this.dshSessionFeed?.diagnostics()??null}:{})},usage_summary:this.sessionEnabled?this.sessions.usageSummary:null,task_observation:this.sessionEnabled?{...this.sessions.taskObservation,evidence_class:this.sessionFixture?'public_fixture':'runtime_metadata'}:null,diagnostic_log:this.log.preview(),limits:{inactive_processes:500,inactive_sessions:200,inactive_retention_ms:600000},semantic_delegation:'not_implemented'};}
}

