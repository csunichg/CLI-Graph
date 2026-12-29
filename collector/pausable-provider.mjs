import fs from 'node:fs';
import path from 'node:path';
import {DiagnosticLog} from '../telemetry/diagnostic-log.mjs';
import {RemoteNativeSessionDlc} from '../modules/remote-native-session.mjs';
import {readOnlyCliCatalog} from '../modules/cli-help.mjs';
/** A process/session collection service can be stopped without stopping any
 * observed CLI. A resume constructs a new collector baseline, never fabricates
 * exit events from processes missing during the pause. */
export class PausableProvider {
 constructor(factory,{projectPreferences=null}={}){if(typeof factory!=='function')throw Error('INVALID_PROVIDER_FACTORY');this.factory=factory;this.projectPreferences=projectPreferences;this.provider=null;this.paused=false;this.running=false;this.archived=null;this.generation=0;this.log=new DiagnosticLog();this.cliHelp=readOnlyCliCatalog();}
 start(){if(this.running||this.paused)return;let p;try{p=this.factory();p.start();}catch(e){try{p?.stop();}catch{}throw e;}this.provider=p;this.running=true;this.generation++;}
 stop(){if(this.running&&this.provider)this.provider.stop();this.running=false;this.paused=false;this.archived=null;this.provider=null;}
 pause(){if(this.paused)return false;if(!this.running||!this.provider)throw Error('MONITOR_NOT_RUNNING');const p=this.provider;try{p.stop();}catch(e){this.log.add('monitor_pause_failed');throw e;}this.running=false;this.archived=p.snapshot();this.provider=null;this.paused=true;this.log.add('monitor_paused');return true;}
 resume(){if(!this.paused)return false;let p;try{p=this.factory();p.start();}catch(e){try{p?.stop();}catch{}this.log.add('monitor_resume_failed');throw e;}this.provider=p;this.running=true;this.paused=false;this.archived=null;this.generation++;this.log.add('monitor_resumed');return true;}
 // Changing observation scope discards the previous anonymous snapshot. Do
 // not preserve a detailed snapshot in a basic-mode pause or retry.
 reconfigure(factory){
  if(typeof factory!=='function')throw Error('INVALID_PROVIDER_FACTORY');
  const wasRunning=this.running;const next=wasRunning?factory():null; // construction is observation-free
  if(wasRunning){try{this.provider.stop();}catch(e){try{next.stop();}catch{}throw Error('MONITOR_SCOPE_STOP_FAILED');}}
  this.running=false;this.provider=null;this.archived=null;this.paused=true;this.factory=factory;
  if(!wasRunning){this.generation++;return true;}
  try{next.start();this.provider=next;this.running=true;this.paused=false;this.generation++;return true;}
  catch(e){try{next.stop();}catch{}this.generation++;this.log.add('monitor_resume_failed');return false;}
 }
 projectKeys(snapshot){const t=snapshot?.task_observation;if(t?.project_identity_scope!=='device_local')return [];return [...new Set((t.project_bindings||[]).map(x=>x.project_key).filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))];}
 updateProjectAlias(key,alias){
  if(!this.projectPreferences||!this.running||this.paused||!this.provider)throw Error('PROJECT_ALIAS_UNAVAILABLE');
  const s=this.provider.snapshot();if(s.task_observation?.connection_state!=='current')throw Error('PROJECT_ALIAS_UNAVAILABLE');
  return this.projectPreferences.setAlias(key,alias,this.projectKeys(s));
 }
 clearDiagnostics(){
  if(this.provider){if(typeof this.provider.clearDiagnostics!=='function')throw Error('CLEAR_DIAGNOSTICS_UNAVAILABLE');this.provider.clearDiagnostics();}
  else if(this.archived)this.archived={...this.archived,diagnostic_log:{retention:'memory_only',dropped:0,rejected:0,entries:[]}};
  else throw Error('CLEAR_DIAGNOSTICS_UNAVAILABLE');
  this.log.clear();return {cleared:true};
 }
 snapshot(){
  const s=this.provider?this.provider.snapshot():(this.archived||{mode:'unavailable',process_streams:[],session_feed:{health:'disabled',nodes:[]}});
  let projects={enabled:false,identity_scope:'service_run',aliases:[]};
  if(this.projectPreferences)try{projects=this.projectPreferences.view(this.projectKeys(s));}catch{projects={enabled:false,identity_scope:'device_local',aliases:[],error:'local_preferences_unavailable'};}
  const own=this.log.preview(),up=s.diagnostic_log;
  const diagnostic_log={clear_supported:this.paused?!!this.archived:typeof this.provider?.clearDiagnostics==='function',retention:'memory_only',dropped:(up?.dropped||0)+own.dropped,rejected:(up?.rejected||0)+own.rejected,entries:[...(up?.entries||[]),...own.entries].sort((a,b)=>a.last_ms-b.last_ms).slice(-500)};
  const stale=n=>n.status==='observed'?{...n,status:'stale'}:n;
  return {...s,...(this.paused?{timestamp_ms:Date.now(),process_streams:(s.process_streams||[]).map(x=>({...x,health:'unavailable',nodes:(x.nodes||[]).map(stale),edges:(x.edges||[]).map(stale)})),session_feed:s.session_feed?{...s.session_feed,health:'disabled',nodes:(s.session_feed.nodes||[]).map(stale)}:null,task_observation:s.task_observation?{...s.task_observation,connection_state:'stale'}:null,usage_summary:s.usage_summary?{...s.usage_summary,state:'stale'}:null,resource_summary:s.resource_summary?{...s.resource_summary,state:s.resource_summary.state==='unknown'?'unknown':'stale'}:null}:{}),monitor_control:{supported:true,paused:this.paused,running:this.running,generation:this.generation},cli_help:this.cliHelp,project_preferences:projects,diagnostic_log};
 }
}


const scopes=['codex','dsh','kimi-code','minimax-code'];
const exactKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const LOCAL_SESSION_CONSENT='local_session_metadata_v1';
// In-App consent applies only to this service lifetime. No preference file,
// archive, vendor login or model request; installing a companion never starts it.
export class ConsumerMonitorMode{
 constructor({root,provider,basicFactory,sessionFactory=null,store=null,processEnabled=[],codexEnabled=true,onCodexSelection=null,started=()=>false,blocked=()=>false,remoteFactory=store=>new RemoteNativeSessionDlc(store)}){
  Object.assign(this,{root,provider,basicFactory,sessionFactory,store,processEnabled,codexEnabled,onCodexSelection,started,blocked,remoteFactory});this.downloading=false;this.selected=[];this.revision=0;this.cache=null;this.cacheAt=0;
 }
 choices(fresh=false){
  if(!fresh&&this.cache&&Date.now()-this.cacheAt<3000)return structuredClone(this.cache);
  const choices=scopes.map(id=>{
   const process_enabled=id==='codex'?this.codexEnabled:this.processEnabled.includes(id);
   if(id==='codex'&&!process_enabled)return {id,process_enabled,state:'disabled',bundled:false};
   if(!this.store||typeof this.sessionFactory!=='function')return {id,process_enabled,state:'not_packaged',bundled:false};
   let status;
   try{if(id==='codex'){this.store.verifyBuiltin();status='available';}
    else{const s=this.store.status(id).state;status=s==='installed_disabled'?'available':s;}}
   catch(e){status=e.code==='ENOENT'?'not_packaged':'corrupt_or_unsafe';}
   const bundled=id!=='codex'&&status==='not_installed'&&fs.existsSync(path.join(path.dirname(this.root),id+'-session','manifest.json'));
   let remote_dlc=null;if(id!=='codex'&&status==='not_installed'&&!bundled)try{remote_dlc=this.remoteFactory(this.store).plan(id);}catch{}
   return {id,process_enabled,state:status,bundled,remote_dlc};
  });
  this.cache=choices;this.cacheAt=Date.now();return structuredClone(choices);
 }
 snapshot(){return {downloading:this.downloading,mode:this.selected.length?'detailed':'basic',session_modules:[...this.selected],revision:this.revision,choices:this.choices(),consent_required:true};}
 factory(ids){return ids.length?()=>this.sessionFactory([...ids]):this.basicFactory;}
 install(id){
  if(!this.started()||this.blocked()||this.downloading)throw Error('MONITOR_NOT_READY');
  if(!scopes.slice(1).includes(id))throw Error('UNKNOWN_SESSION_MODULE');
  if(!this.store||!this.sessionFactory)throw Error('SESSION_CORE_NOT_PACKAGED');
  const choice=this.choices(true).find(c=>c.id===id);
  if(choice.state==='available')return {id,state:'available'};
  if(choice.state!=='not_installed'||!choice.bundled)throw Error('SESSION_COMPANION_UNAVAILABLE');
  try{this.store.install(id,path.join(path.dirname(this.root),id+'-session'));}catch{throw Error('SESSION_COMPANION_VERIFICATION_FAILED');}
  this.cache=null;return {id,state:'available'};
 }
 async download(id){
  if(!this.started()||this.blocked()||this.downloading)throw Error('MONITOR_NOT_READY');
  if(!scopes.slice(1).includes(id))throw Error('UNKNOWN_SESSION_MODULE');
  if(!this.store||!this.sessionFactory)throw Error('SESSION_CORE_NOT_PACKAGED');
  const c=this.choices(true).find(c=>c.id===id);if(c.state==='available')return {id,state:'available'};
  if(c.bundled||!c.remote_dlc?.available)throw Error('REMOTE_SESSION_UNAVAILABLE');
  this.downloading=true;try{await this.remoteFactory(this.store).install(id);return {id,state:'available'};}finally{this.downloading=false;this.cache=null;}
 }
 remove(id){
  if(!this.started()||this.blocked()||this.downloading||!this.provider.paused||this.provider.running||this.selected.includes(id))throw Error('SESSION_REMOVE_REQUIRES_PAUSED_DISABLED');
  if(!scopes.slice(1).includes(id)||!this.store||!this.sessionFactory)throw Error('UNKNOWN_SESSION_MODULE');
  if(this.choices(true).find(c=>c.id===id).state!=='available')throw Error('SESSION_COMPANION_UNAVAILABLE');
  const removed=this.store.uninstall(id);this.cache=null;return {id,removed};
 }
 switch(body){
  if(!this.started())throw Error('MONITOR_NOT_READY');
  let ids=[];
  if(exactKeys(body,['mode'])&&body.mode==='basic'){}
  else if(exactKeys(body,['mode','session_modules','consent'])&&body.mode==='detailed'&&body.consent===LOCAL_SESSION_CONSENT&&Array.isArray(body.session_modules)&&body.session_modules.length>=1&&body.session_modules.length<=4&&new Set(body.session_modules).size===body.session_modules.length&&body.session_modules.every(id=>scopes.includes(id))){
   if(this.blocked()||this.downloading)throw Error('MONITOR_NOT_READY');
   ids=scopes.filter(id=>body.session_modules.includes(id));
   const choices=this.choices(true);
   if(ids.some(id=>!choices.some(c=>c.id===id&&c.state==='available'&&c.process_enabled)))throw Error('SESSION_SELECTION_UNAVAILABLE');
  }else throw Error('SESSION_CONSENT_REQUIRED');
  if(JSON.stringify(ids)===JSON.stringify(this.selected))return {changed:false,...this.snapshot()};
  let ok;
  try{ok=this.provider.reconfigure(this.factory(ids));}catch(e){if(e.message==='MONITOR_SCOPE_STOP_FAILED')throw e;throw Error('MONITOR_SCOPE_UNAVAILABLE');}
  this.revision++;this.cache=null;
  if(!ok){this.selected=[];this.provider.factory=this.basicFactory;return {changed:true,failed:true,error:'MONITOR_SCOPE_START_FAILED',...this.snapshot()};}
  this.selected=ids;return {changed:true,...this.snapshot()};
 }
 // Only restart the Graph collectors, not a vendor program. A process module
 // change cannot implicitly add a session reader.
 configureInitialScope(ids){
  if(this.provider.running||this.started()||!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!scopes.includes(id)))throw Error('INVALID_GUIDED_SCOPE');
  if(typeof this.onCodexSelection!=='function')throw Error('GUIDED_SCOPE_UNAVAILABLE');
  this.codexEnabled=ids.includes('codex');this.onCodexSelection(this.codexEnabled);this.processEnabled.splice(0,this.processEnabled.length,...ids.filter(id=>id!=='codex'));this.cache=null;this.revision++;
 }
 reopenGuide(){
  if(this.provider.running||!this.provider.paused||this.blocked()||this.downloading)throw Error('GUIDE_PAUSE_REQUIRED');
  if(typeof this.onCodexSelection!=='function')throw Error('GUIDED_SCOPE_UNAVAILABLE');
  this.provider.reconfigure(this.basicFactory);this.selected=[];this.codexEnabled=false;this.onCodexSelection(false);this.processEnabled.splice(0);this.cache=null;this.revision++;
 }
 processModuleAdded(id){
  if(!scopes.includes(id))throw Error('UNKNOWN_CLI');
  const codex=id==='codex';
  if(codex?this.codexEnabled:this.processEnabled.includes(id))return;
  if(codex&&typeof this.onCodexSelection!=='function')throw Error('GUIDED_SCOPE_UNAVAILABLE');
  const set=on=>{if(codex){this.codexEnabled=on;this.onCodexSelection(on);}else if(on)this.processEnabled.push(id);else this.processEnabled.splice(this.processEnabled.indexOf(id),1);this.cache=null;};
  set(true);
  if(!this.provider.running){this.revision++;return;}
  try{
   if(this.provider.reconfigure(this.factory(this.selected))){this.revision++;return;}
   this.selected=[];this.revision++;this.provider.factory=this.basicFactory;
  }catch(e){set(false);throw Error('OBSERVATION_MODULE_START_FAILED');}
  set(false);throw Error('OBSERVATION_MODULE_START_FAILED');
 }
}
