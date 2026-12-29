import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import readline from 'node:readline';
import {P0SnapshotAdapter} from './p0-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {SessionFeed} from './session-feed.mjs';

import {Feed,root} from './feed.mjs';
export {Feed,root} from './feed.mjs';
import {platformIdentity} from './windows-identity.mjs';
export {platformIdentity} from './windows-identity.mjs';
function localEnv(salt){
  const allowed=new Set(['PATH','SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT','USERPROFILE','HOMEDRIVE','HOMEPATH','HOME','APPDATA','LOCALAPPDATA','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)','PROCESSOR_ARCHITECTURE','TEMP','TMP','USERNAME','USERDOMAIN','CODEX_HOME']);
  const e=Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.has(k.toUpperCase())));
  return {...e,DOTNET_CLI_HOME:path.join(root,'tools','dotnet-cli-home'),NUGET_PACKAGES:path.join(root,'tools','nuget-packages'),DOTNET_CLI_TELEMETRY_OPTOUT:'1',AI_CLI_GRAPH_SESSION_SALT:salt};
}
export class WindowsLive {
  constructor({sessionEnabled=false,cycleSeconds=120}={}){
    if(!Number.isInteger(cycleSeconds)||cycleSeconds<3||cycleSeconds>120)throw new Error('INVALID_CYCLE_SECONDS');
    const identity=platformIdentity();this.identity=identity;this.graph=new ReplayGraph();this.sessions=new SessionFeed();this.sessionEnabled=sessionEnabled===true;this.started=Date.now();this.adapter=new P0SnapshotAdapter({host_id:identity.host_id,boot_id:identity.boot_id});
    const portable=path.join(root,'tools','dotnet10','dotnet.exe'),exe=fs.existsSync(portable)?portable:'dotnet.exe',candidates=[path.join(root,'tools','probe-role-build','AgentSpeed.Probe.dll'),path.join(root,'upstream','agent-speed','windows','tools','AgentSpeed.Probe','bin','Debug','net10.0','AgentSpeed.Probe.dll')].filter(p=>fs.existsSync(p));const dll=candidates.sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0];if(!dll)throw new Error('BUILD_PROBE_FIRST');
    const env=localEnv(randomBytes(32).toString('hex'));
    this.processFeed=new Feed({exe,dll,env,args:['p0-processes','--watch',String(cycleSeconds)],onMessage:raw=>{for(const e of this.adapter.convert(raw))this.graph.apply(e);this.prune();},onLost:()=>this.graph.disconnect()});
    this.sessionFeed=this.sessionEnabled?new Feed({exe,dll,env,args:['p0-watch',String(cycleSeconds)],onMessage:raw=>this.sessions.apply(raw),onLost:()=>this.sessions.disconnect()}):null;
  }
  start(){this.processFeed.start();this.sessionFeed?.start();}
  stop(){this.processFeed.stop();this.sessionFeed?.stop();}
  prune(){
    const now=Date.now();
    for(const s of this.graph.streams.values()){
      const inactive=[...s.nodes.values()].filter(n=>n.status!=='observed').sort((a,b)=>b.last_seen_ms-a.last_seen_ms);
      for(const [i,n] of inactive.entries())if(i>=500||now-n.last_seen_ms>600000)s.nodes.delete(n.id);
      for(const [id,e] of s.edges)if(!s.nodes.has(e.from)||!s.nodes.has(e.to))s.edges.delete(id);
      if(s.retired.size>64)s.retired.delete(s.retired.values().next().value);
    }
    // Bound retired generations in a long live service (offline replay retains all).
    if(this.adapter.retired.size>64)this.adapter.retired.delete(this.adapter.retired.values().next().value);
    if(this.sessions.retired.size>64)this.sessions.retired.delete(this.sessions.retired.values().next().value);
  }
  snapshot(){return {schema_version:1,mode:'live_windows',timestamp_ms:Date.now(),started_at_ms:this.started,identity_quality:this.identity.boot_identity,process_streams:this.graph.snapshot(),session_feed:this.sessionEnabled?this.sessions.snapshot():{health:'disabled',nodes:[],process_binding:'unknown',semantic_delegation:'not_implemented'},diagnostics:{process:this.processFeed.diagnostics(),session:this.sessionFeed?.diagnostics()??null},limits:{inactive_processes:500,inactive_sessions:200,inactive_retention_ms:600000},semantic_delegation:'not_implemented'};}
}
