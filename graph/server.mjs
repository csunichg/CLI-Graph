import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import {WindowsLive,root} from '../collector/windows-live.mjs';
import {LinuxLive} from '../collector/linux-live.mjs';
import {ModularWindowsLive} from '../collector/modular-windows.mjs';
import {ModularLinuxLive} from '../collector/modular-linux.mjs';
import {ProjectPreferences} from '../telemetry/project-preferences.mjs';
import {PausableProvider} from '../collector/pausable-provider.mjs';
import {P0SnapshotAdapter} from '../collector/p0-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {startGraphServer} from './local-http.mjs';
export {startGraphServer} from './local-http.mjs';
export async function replayProvider(file,evidenceClass){
  if(!['real_os_snapshot','synthetic'].includes(evidenceClass))throw new Error('EXPLICIT_REPLAY_CLASS_REQUIRED');
  const graph=new ReplayGraph();let a=null;
  let n=0;for await(const line of readline.createInterface({input:fs.createReadStream(file,{encoding:'utf8'}),crlfDelay:Infinity})){
    if(!line.trim())continue;if(line.length>2*1024*1024)throw new Error('OVERSIZE_REPLAY');
    const raw=JSON.parse(line.replace(/^\uFEFF/,''));
    if(!a)a=new P0SnapshotAdapter({host_id:'replay-local',boot_id:'isolated-capture',evidence_class:evidenceClass,source:raw.source});
    for(const e of a.convert(raw))graph.apply(e);n++;
  }
  graph.finishReplay();
  return {start(){},stop(){},snapshot(){return {schema_version:1,mode:'replay_capture',timestamp_ms:Date.now(),identity_quality:'isolated_replay_capture',capture_snapshots:n,evidence_class:evidenceClass,process_streams:graph.snapshot(),session_feed:{health:'disabled',nodes:[],process_binding:'unknown',semantic_delegation:'not_implemented'},semantic_delegation:'not_implemented'};}};
}
// The legacy developer entry point is also process-only by default. Never
// start a session reader just because the user launched the old workbench.
export function parseDeveloperOptions(args, platform=process.platform){
  let port=0,duration=0,sessionEnabled=false,noSessions=false,file=null,evidenceClass=null,openBrowser=false,linuxSessions=false,windowsSessions=false,modular=false,installedOnly=false,rememberWorkspaces=false,independentDsh=false;const dlcs=[];
  for(let i=0;i<args.length;i++){
    const x=args[i];if(x==='--port')port=Number(args[++i]);else if(x==='--duration')duration=Number(args[++i]);else if(x==='--sessions')sessionEnabled=true;else if(x==='--no-sessions')noSessions=true;else if(x==='--open')openBrowser=true;else if(x==='--linux-sessions')linuxSessions=true;else if(x==='--windows-sessions')windowsSessions=true;else if(x==='--modular')modular=true;else if(x==='--remember-workspaces')rememberWorkspaces=true;else if(x==='--independent-dsh-session')independentDsh=true;else if(x==='--distribution')installedOnly=true;else if(x==='--dlc')dlcs.push(args[++i]);else if(x==='--replay')file=args[++i];else if(x==='--replay-class')evidenceClass=args[++i];else throw new Error('UNKNOWN_ARGUMENT');
  }
  if(!Number.isInteger(duration)||duration<0||duration>3600)throw new Error('INVALID_DURATION');
  if(noSessions&&(sessionEnabled||linuxSessions||windowsSessions))throw Error('CONFLICTING_SESSION_SCOPE');
  if(sessionEnabled&&(modular||file||platform!=='win32'))throw Error('EXPLICIT_LEGACY_WINDOWS_SESSION_ONLY');
  if((modular&&(file||!['linux','win32'].includes(platform)))||(modular&&platform==='win32'&&(installedOnly||linuxSessions))||(!modular&&(dlcs.length||installedOnly))||(installedOnly&&linuxSessions)||(windowsSessions&&(!modular||file||platform!=='win32'))||(rememberWorkspaces&&(!modular||file||installedOnly||!(platform==='win32'?windowsSessions:linuxSessions)))||(independentDsh&&(!modular||file||installedOnly||platform!=='linux'||!linuxSessions||!dlcs.includes('dsh'))))throw Error('INVALID_MODULAR_OPTIONS');
  return {port,duration,sessionEnabled,file,evidenceClass,openBrowser,linuxSessions,windowsSessions,modular,installedOnly,rememberWorkspaces,independentDsh,dlcs};
}
async function main(){
  const {port,duration,sessionEnabled,file,evidenceClass,openBrowser,linuxSessions,windowsSessions,modular,installedOnly,rememberWorkspaces,independentDsh,dlcs}=parseDeveloperOptions(process.argv.slice(2));
  const projectPreferences=rememberWorkspaces?new ProjectPreferences(path.join(root,'data')):null;
  const projectSalt=projectPreferences?.projectSalt??null;
  const provider=file?await replayProvider(path.resolve(file),evidenceClass):new PausableProvider(()=>modular?(process.platform==='win32'?new ModularWindowsLive({dlcs,sessionEnabled:windowsSessions,projectSalt}):new ModularLinuxLive({dlcs,sessionEnabled:linuxSessions,installedOnly,projectSalt,independentDsh})):process.platform==='linux'?new LinuxLive({sessionEnabled:linuxSessions}):new WindowsLive({sessionEnabled}),{projectPreferences});
  const app=await startGraphServer(provider,{port});
  // Capability embedded in URL fragment only; never sent as part of request path.
  console.log('GRAPH_READY '+app.url);
  if(openBrowser&&process.platform==='win32'){try{const child=spawn('explorer.exe',[app.url],{windowsHide:true,stdio:'ignore',detached:true});child.on('error',()=>console.error('OPEN_BROWSER_MANUALLY'));child.unref();}catch{console.error('OPEN_BROWSER_MANUALLY');}}
  const stop=async()=>{await app.stop();process.exitCode=0;};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  if(duration>0)setTimeout(stop,duration*1000).unref();
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('GRAPH_START_FAILED '+(e?.code??'LOCAL_ERROR'));process.exitCode=1;});
