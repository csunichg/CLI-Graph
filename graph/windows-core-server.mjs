import {startGraphServer} from './local-http.mjs';import {ModularWindowsLive} from '../collector/modular-windows.mjs';import {PausableProvider,ConsumerMonitorMode} from '../collector/pausable-provider.mjs';import {spawn} from 'node:child_process';import path from 'node:path';import {root} from '../collector/feed.mjs';
async function main(){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('WINDOWS_X64_ONLY');
 const dlcs=[],sessionDlcs=[];let codexEnabled=true,consumer=false,historyDays=null,trayControl=false,receipts=false,sessions=false,remember=false,port=0,duration=0,open=false;
 for(let i=2;i<process.argv.length;i++){const arg=process.argv[i];if(arg==='--without-codex')codexEnabled=false;else if(arg==='--dlc')dlcs.push(process.argv[++i]);else if(arg==='--session-dlc')sessionDlcs.push(process.argv[++i]);else if(arg==='--tray-control')trayControl=true;else if(arg==='--consumer')consumer=true;else if(arg==='--receipts')receipts=true;else if(arg==='--sessions')sessions=true;else if(arg==='--remember-workspaces')remember=true;else if(arg==='--retain-history-days')historyDays=Number(process.argv[++i]);else if(arg==='--port')port=Number(process.argv[++i]);else if(arg==='--duration')duration=Number(process.argv[++i]);else if(arg==='--open')open=true;else throw Error('UNKNOWN_ARGUMENT');}
 if(consumer&&(sessions||receipts||remember||historyDays!==null))throw Error('CONSUMER_PROCESS_ONLY');if((sessionDlcs.length||remember)&&!sessions)throw Error('SESSION_OPT_IN_REQUIRED');if(historyDays!==null&&![1,7,30].includes(historyDays))throw Error('INVALID_HISTORY_RETENTION');if(!Number.isInteger(duration)||duration<0||duration>3600)throw Error('INVALID_DURATION');
 let preferences=null,factory;
 if(sessions){const {IsolatedWindowsDistribution}=await import('../collector/isolated-windows-distribution.mjs');if(remember){const {ProjectPreferences}=await import('../telemetry/project-preferences.mjs');preferences=new ProjectPreferences(path.join(root,'data'));}factory=()=>new IsolatedWindowsDistribution({dlcs,codexEnabled,sessionDlcs,projectSalt:preferences?.projectSalt??null});}
 else factory=()=>new ModularWindowsLive({dlcs,codexEnabled,installedOnly:true,sessionEnabled:false});
 const provider=new PausableProvider(factory,{projectPreferences:preferences});
 let consumerSetup=null,consumerMonitorMode=null;
 if(consumer){
  provider.paused=true; // Welcome screen: do not start native observation yet.
  const {ConsumerPreferences}=await import('../modules/consumer-preferences.mjs');
  const {ConsumerSetup}=await import('../modules/consumer-setup.mjs');
  let store=null,sessionFactory=null; // metadata-only preflight; no observer is started here
  try{
   const {WindowsSessionStore}=await import('../modules/windows-session-store.mjs');
   const {IsolatedWindowsDistribution}=await import('../collector/isolated-windows-distribution.mjs');
   store=new WindowsSessionStore(root);sessionFactory=ids=>new IsolatedWindowsDistribution({dlcs,codexEnabled,sessionDlcs:ids.filter(id=>id!=='codex'),sessionModules:ids});
  }catch{} // Process-only packages remain usable.
  consumerMonitorMode=new ConsumerMonitorMode({root,provider,basicFactory:factory,sessionFactory,store,processEnabled:dlcs,codexEnabled,onCodexSelection:on=>{codexEnabled=on;},started:()=>consumerSetup?.started===true,blocked:()=>consumerSetup?.preparing||consumerSetup?.job?.running===true});
  consumerSetup=new ConsumerSetup(root,{preferences:(!codexEnabled||dlcs.length)?null:new ConsumerPreferences(root),canRemove:id=>provider.paused&&!provider.running&&!consumerMonitorMode.choices(true).find(c=>c.id===id)?.process_enabled,reopenScope:()=>consumerMonitorMode.reopenGuide(),configureScope:ids=>consumerMonitorMode.configureInitialScope(ids),onStart:()=>{if(provider.paused)provider.resume();},enableModule:id=>consumerMonitorMode.processModuleAdded(id)});
  consumerSetup.restore();
 }
 let app,stopping=false;const stop=async()=>{if(stopping)return;stopping=true;if(trayControl){process.stdin.pause();process.stdin.destroy();}await app.stop();process.exitCode=0;};app=await startGraphServer(provider,{port,historyDays,consumerSetup,consumerMonitorMode,receiptActors:receipts?['local-controller',...(codexEnabled?['codex']:[]),...new Set(dlcs)]:null,onShutdown:trayControl?stop:null});console.log('GRAPH_READY '+app.url);if(receipts)console.log('GRAPH_RECEIPT_CAPABILITY '+app.receiptToken);
 if(open){try{const p=spawn('explorer.exe',[app.url],{windowsHide:false,detached:true,stdio:'ignore'});p.on('error',()=>console.error('OPEN_BROWSER_MANUALLY'));p.unref();}catch{console.error('OPEN_BROWSER_MANUALLY');}}
 if(trayControl){process.stdin.once('end',stop);process.stdin.once('close',stop);process.stdin.once('error',stop);process.stdin.resume();}process.once('SIGINT',stop);process.once('SIGTERM',stop);if(duration>0)setTimeout(stop,duration*1000).unref();
}
main().catch(e=>{console.error('WINDOWS_GRAPH_START_FAILED '+(e.code||e.message));process.exitCode=1;});
