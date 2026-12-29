// Linux x64 process-discovery core preview. Only Codex rule descriptor ships
// in the core; a locally authenticated DLC must be installed before enabling.
// Session collection is explicit opt-in, available in the separate Codex-only
// session-capable core preview; ordinary process-only preview has no parser.
import {startGraphServer} from './local-http.mjs';
import {ModularLinuxLive} from '../collector/modular-linux.mjs';
import {PausableProvider,ConsumerMonitorMode} from '../collector/pausable-provider.mjs';
import {spawn} from 'node:child_process';
import {root} from '../collector/feed.mjs';
async function main(){
 const dlcs=[],sessionDlcs=[];let codexEnabled=true,consumer=false,historyDays=null,trayControl=false,receipts=false,port=0,duration=0,open=false,sessions=false,remember=false;
 for(let i=2;i<process.argv.length;i++){const x=process.argv[i];if(x==='--without-codex')codexEnabled=false;else if(x==='--dlc')dlcs.push(process.argv[++i]);else if(x==='--tray-control')trayControl=true;else if(x==='--consumer')consumer=true;else if(x==='--receipts')receipts=true;else if(x==='--sessions')sessions=true;else if(x==='--session-dlc')sessionDlcs.push(process.argv[++i]);else if(x==='--remember-workspaces')remember=true;else if(x==='--retain-history-days')historyDays=Number(process.argv[++i]);else if(x==='--port')port=Number(process.argv[++i]);else if(x==='--duration')duration=Number(process.argv[++i]);else if(x==='--open')open=true;else throw Error('UNKNOWN_ARGUMENT');}
 if(process.platform!=='linux'||process.arch!=='x64')throw Error('PREVIEW_LINUX_X64_ONLY');
 if(historyDays!==null&&![1,7,30].includes(historyDays))throw Error('INVALID_HISTORY_RETENTION');if(!Number.isInteger(duration)||duration<0||duration>3600)throw Error('INVALID_DURATION');
 if(consumer&&(sessions||receipts||remember||historyDays!==null))throw Error('CONSUMER_PROCESS_ONLY');if((sessionDlcs.length||remember)&&!sessions)throw Error('SESSION_OPT_IN_REQUIRED');
 let factory,projectPreferences=null;
 if(sessions){
  const {IsolatedLinuxDistribution}=await import('../collector/isolated-linux-distribution.mjs').catch(()=>{throw Error('NATIVE_SESSION_CORE_NOT_PACKAGED');});
  if(remember){const {ProjectPreferences}=await import('../telemetry/project-preferences.mjs');const {root}=await import('../collector/feed.mjs');const path=await import('node:path');projectPreferences=new ProjectPreferences(path.join(root,'data'));}
  factory=()=>new IsolatedLinuxDistribution({dlcs,codexEnabled,sessionDlcs,projectSalt:projectPreferences?.projectSalt??null});
 }else factory=()=>new ModularLinuxLive({dlcs,codexEnabled,installedOnly:true});
 const provider=new PausableProvider(factory,{projectPreferences});
 let consumerSetup=null,consumerMonitorMode=null;
 if(consumer){
  provider.paused=true; // Welcome screen: do not start native observation yet.
  const {ConsumerPreferences}=await import('../modules/consumer-preferences.mjs');
  const {ConsumerSetup}=await import('../modules/consumer-setup.mjs');
  let store=null,sessionFactory=null; // metadata-only preflight; no observer is started here
  try{
   const {NativeSessionStore}=await import('../modules/native-session-store.mjs');
   const {IsolatedLinuxDistribution}=await import('../collector/isolated-linux-distribution.mjs');
   store=new NativeSessionStore(root);sessionFactory=ids=>new IsolatedLinuxDistribution({dlcs,codexEnabled,sessionDlcs:ids.filter(id=>id!=='codex'),sessionModules:ids});
  }catch{} // Process-only packages remain usable.
  consumerMonitorMode=new ConsumerMonitorMode({root,provider,basicFactory:factory,sessionFactory,store,processEnabled:dlcs,codexEnabled,onCodexSelection:on=>{codexEnabled=on;},started:()=>consumerSetup?.started===true,blocked:()=>consumerSetup?.preparing||consumerSetup?.job?.running===true});
  consumerSetup=new ConsumerSetup(root,{preferences:(!codexEnabled||dlcs.length)?null:new ConsumerPreferences(root),canRemove:id=>provider.paused&&!provider.running&&!consumerMonitorMode.choices(true).find(c=>c.id===id)?.process_enabled,reopenScope:()=>consumerMonitorMode.reopenGuide(),configureScope:ids=>consumerMonitorMode.configureInitialScope(ids),onStart:()=>{if(provider.paused)provider.resume();},enableModule:id=>consumerMonitorMode.processModuleAdded(id)});
  consumerSetup.restore();
 }
 let app,stopping=false;const stop=async()=>{if(stopping)return;stopping=true;if(trayControl){process.stdin.pause();process.stdin.destroy();}await app.stop();process.exitCode=0;};app=await startGraphServer(provider,{port,historyDays,consumerSetup,consumerMonitorMode,receiptActors:receipts?['local-controller',...(codexEnabled?['codex']:[]),...new Set(dlcs)]:null,onShutdown:trayControl?stop:null});console.log('GRAPH_READY '+app.url);if(receipts)console.log('GRAPH_RECEIPT_CAPABILITY '+app.receiptToken);
 if(open){try{const p=spawn('xdg-open',[app.url],{detached:true,stdio:'ignore'});p.on('error',()=>console.error('OPEN_BROWSER_MANUALLY'));p.unref();}catch{console.error('OPEN_BROWSER_MANUALLY');}}
 if(trayControl){process.stdin.once('end',stop);process.stdin.once('close',stop);process.stdin.once('error',stop);process.stdin.resume();}process.once('SIGINT',stop);process.once('SIGTERM',stop);if(duration>0)setTimeout(stop,duration*1000).unref();
}
main().catch(e=>{console.error('GRAPH_START_FAILED '+(e.code||e.message||'LOCAL_ERROR'));process.exitCode=1;});
