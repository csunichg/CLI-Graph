import fs from 'node:fs';import path from 'node:path';import {randomBytes} from 'node:crypto';
import {Feed,root} from './feed.mjs';import {ModularWindowsLive} from './modular-windows.mjs';
import {ModularSessionFeed} from './modular-session-feed.mjs';import {PartitionedSessionFeed} from './partitioned-session-feed.mjs';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
import {WindowsSessionStore} from '../modules/windows-session-store.mjs';
export class IsolatedWindowsDistribution{
 constructor({dlcs=[],codexEnabled=true,sessionDlcs=[],sessionModules=null,projectSalt=null,cycleSeconds=120,fixtureHome=null}={}){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('WINDOWS_X64_ONLY');
  if(!Array.isArray(sessionDlcs)||new Set(sessionDlcs).size!==sessionDlcs.length||sessionDlcs.some(h=>!['dsh','kimi-code','minimax-code'].includes(h)||!dlcs.includes(h)))throw Error('INVALID_WINDOWS_SESSION_SELECTION');
  if(projectSalt!==null&&(typeof projectSalt!=='string'||!/^[a-f0-9]{64}$/.test(projectSalt)))throw Error('INVALID_PROJECT_SALT');
  this.process=new ModularWindowsLive({dlcs,codexEnabled,cycleSeconds,installedOnly:true,sessionEnabled:false});
  this.store=new WindowsSessionStore(root);this.log=new DiagnosticLog();if(sessionModules!==null&&!Array.isArray(sessionModules))throw Error('INVALID_NATIVE_SESSION_SELECTION');const available=[...(codexEnabled?['codex']:[]),...sessionDlcs];this.selected=sessionModules===null?[...available]:[...sessionModules];if(!this.selected.length||new Set(this.selected).size!==this.selected.length||this.selected.some(h=>!available.includes(h)))throw Error('INVALID_NATIVE_SESSION_SELECTION');this.statuses=new Map();this.running=false;this.fixture=fixtureHome!==null;
  const split=this.selected.length>1,identity=projectSalt?'device_local':'service_run';
  this.sessions=split?new PartitionedSessionFeed(this.selected,this.selected.map(id=>({id,modules:[id]})),{projectIdentityScope:identity}):new ModularSessionFeed(this.selected,{projectIdentityScope:identity,standaloneDlc:this.selected[0]!=='codex'});
  const allowed=new Set(['PATH','SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT','PROCESSOR_ARCHITECTURE','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE','DOTNET_ROOT','HOMEDRIVE','HOMEPATH']);
  const shared=Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.has(k.toUpperCase())));
  const secrets={AI_CLI_GRAPH_SESSION_SALT:randomBytes(32).toString('hex'),...(projectSalt?{AI_CLI_GRAPH_PROJECT_SALT:projectSalt}:{})};
  const portable=path.join(root,'tools','dotnet10','dotnet.exe'),exe=fs.existsSync(portable)?portable:'dotnet.exe';
  let fixture=null;if(this.fixture){fixture=fs.realpathSync(fixtureHome);const base=fs.realpathSync(path.join(root,'build'));if(!fixture.toLowerCase().startsWith(base.toLowerCase()+path.sep)||!fs.statSync(fixture).isDirectory())throw Error('INVALID_FIXTURE_HOME');}
  this.feeds=new Map(this.selected.map(id=>{
   const dll=path.join(id==='codex'?this.store.builtinDir():this.store.target(id),'GraphSession-'+id+'.dll');
   const key=({codex:'CODEX_HOME',dsh:'DSH_HOME','kimi-code':'KIMI_CODE_HOME','minimax-code':'MINIMAX_DATA_DIR'})[id];
   const env={...shared,...secrets,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',...(!fixture&&process.env[key]?{[key]:process.env[key]}:{}),...(!fixture&&id==='minimax-code'&&process.env.MAVIS_DATA_DIR?{MAVIS_DATA_DIR:process.env.MAVIS_DATA_DIR}:{})};
   if(fixture)for(const k of ['USERPROFILE','HOME','LOCALAPPDATA','APPDATA','DOTNET_CLI_HOME'])env[k]=fixture;
   const beforeLaunch=()=>{try{const p=id==='codex'?this.store.verifyBuiltin():this.store.verifyInstalled(id);if(p.toLowerCase()!==dll.toLowerCase())throw Error('WRONG_WINDOWS_ENTRYPOINT');this.statuses.set(id,'enabled_verified');}catch(e){this.statuses.set(id,id==='codex'?'corrupt_or_unsafe':this.store.status(id).state);this.log.add(this.statuses.get(id)==='not_installed'?'module_not_installed':'event_rejected',{module_id:id});throw e;}};
   const onLost=()=>{if(split)this.sessions.disconnect(id);else this.sessions.disconnect();if(this.running)this.log.add('collector_connection_lost',{module_id:id});};
   const args=['--watch',String(cycleSeconds),...(fixture?['--fixture-home',fixture]:[])];
   return [id,new Feed({exe,dll,args,env,beforeLaunch,startupTimeoutMs:120000,onMessage:raw=>{try{if(split)this.sessions.apply(id,raw);else this.sessions.apply(raw);}catch(e){this.log.add('event_rejected',{module_id:id});throw e;}},onLost})];
  }));
 }
 clearDiagnostics(){this.process.clearDiagnostics();this.log.clear();}
 start(){this.running=true;this.process.start();for(const f of this.feeds.values())f.start();}
 stop(){this.running=false;this.process.stop();for(const f of this.feeds.values())f.stop();}
 snapshot(){const s=this.process.snapshot(),own=this.log.preview(),up=s.diagnostic_log;return {...s,diagnostic_log:{retention:'memory_only',dropped:(up?.dropped||0)+own.dropped,rejected:(up?.rejected||0)+own.rejected,entries:[...(up?.entries||[]),...own.entries].sort((a,b)=>a.last_ms-b.last_ms).slice(-500)},distribution_mode:'verified_windows_native_session_preview',module_catalog:s.module_catalog.map(m=>{const status=this.selected.includes(m.id)?this.statuses.get(m.id)||'starting':['dsh','kimi-code','minimax-code'].includes(m.id)?'not_requested':undefined;return {...m,...(status?{session_module_status:status}:{}),capabilities:status==='enabled_verified'?[...m.capabilities,'session_observation']:m.capabilities};}),session_feed:this.sessions.snapshot(),usage_summary:this.sessions.usageSummary,task_observation:{...this.sessions.taskObservation,evidence_class:this.fixture?'public_fixture':'runtime_metadata'},diagnostics:{...s.diagnostics,session_partitions:[...this.feeds].map(([id,f])=>({id,...f.diagnostics()}))}};}
}
