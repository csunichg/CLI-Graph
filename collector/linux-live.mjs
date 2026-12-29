import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {root,Feed} from './feed.mjs';
import {P0SnapshotAdapter} from './p0-adapter.mjs';
import {ReplayGraph} from '../correlator/replay-graph.mjs';
import {SessionFeed} from './session-feed.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,32);
function linuxIdentity(){
 if(process.platform!=='linux')throw new Error('LINUX_NATIVE_ONLY');
 const host_id='h-'+hash(os.hostname()+'\0'+os.userInfo().username);
 try{const boot=fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim();if(!/^[a-f0-9-]{36}$/.test(boot))throw new Error();return {host_id,boot_id:'b-'+hash(boot),boot_identity:'linux_boot_id'};}
 catch{return {host_id,boot_id:'unverified-'+randomUUID(),boot_identity:'isolated_service_run'};}
}
export class LinuxLive {
 constructor({cycleSeconds=120,sessionEnabled=false,fixtureDayStart=null}={}){
  if(!Number.isInteger(cycleSeconds)||cycleSeconds<3||cycleSeconds>120)throw new Error('INVALID_CYCLE_SECONDS');
  this.identity=linuxIdentity();this.graph=new ReplayGraph();this.sessions=new SessionFeed();this.started=Date.now();this.sessionEnabled=sessionEnabled;
  this.adapter=new P0SnapshotAdapter({host_id:this.identity.host_id,boot_id:this.identity.boot_id,source:'agentspeed-linux-p1'});
  const exe=path.join(root,'build','p1-linux-process-exporter');if(!fs.existsSync(exe))throw new Error('BUILD_LINUX_PROBE_FIRST');
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TZ','CODEX_HOME','KIMI_CODE_HOME','MINIMAX_DATA_DIR','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME','LD_LIBRARY_PATH'].includes(k)));
  this.processFeed=new Feed({exe,dll:null,args:['--watch',String(cycleSeconds)],env,onMessage:raw=>{for(const e of this.adapter.convert(raw))this.graph.apply(e);this.prune();},onLost:()=>this.graph.disconnect()});
  if(sessionEnabled){const sessionExe=path.join(root,'build','p1-linux-session-exporter');if(!fs.existsSync(sessionExe))throw new Error('BUILD_LINUX_SESSION_PROBE_FIRST');const args=['--watch',String(cycleSeconds)];if(fixtureDayStart!==null){if(!Number.isSafeInteger(fixtureDayStart)||fixtureDayStart<1)throw new Error('INVALID_FIXTURE_DAY');args.push('--fixture-day-start',String(fixtureDayStart));}this.sessionFeed=new Feed({exe:sessionExe,dll:null,args,env:{...env,AI_CLI_GRAPH_SESSION_SALT:randomBytes(32).toString('hex')},onMessage:raw=>this.sessions.apply(raw),onLost:()=>this.sessions.disconnect()});}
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
  if(this.sessions.retired.size>64)this.sessions.retired.delete(this.sessions.retired.values().next().value);
  if(this.adapter.retired.size>64)this.adapter.retired.delete(this.adapter.retired.values().next().value);
 }
 snapshot(){return {schema_version:1,mode:'live_linux',timestamp_ms:Date.now(),started_at_ms:this.started,identity_quality:this.identity.boot_identity,process_streams:this.graph.snapshot(),session_feed:this.sessionEnabled?this.sessions.snapshot():{health:'disabled',nodes:[],process_binding:'unknown',semantic_delegation:'not_implemented',reason:'linux_sessions_opt_in'},diagnostics:{process:this.processFeed.diagnostics(),session:this.sessionFeed?.diagnostics()??null},limits:{inactive_processes:500,inactive_retention_ms:600000},semantic_delegation:'not_implemented'};}
}
