// Explicit opt-in, local bounded archive only. Never receives raw vendor logs,
// prompts, command lines, credentials or token usage. No archive is opened by
// default. Historic records are never fed back into live state/notifications.
import fs from 'node:fs';
import path from 'node:path';
import {createHmac,randomBytes} from 'node:crypto';
import {diagnosticView} from './diagnostic-view.mjs';
const DAYS=new Set([1,7,30]), DAY=86400000, LIMIT=3000, MAX_BYTES=2*1024*1024;
const modules=new Set(['codex','dsh','kimi-code','minimax-code']);
const actors=new Set([...modules,'local-controller','local-worker']);
const taskKinds=new Set(['dispatched','accepted','started','step_started','waiting_approval','resumed','completed','failed','cancelled','interrupted','ended_unknown','result_returned']);
const receiptKinds=new Set([...taskKinds,'approved','denied']);
const codes=new Set(['collector_start','collector_stop','collector_connection_lost','collector_reconnected','module_abi_mismatch','module_not_installed','module_version_incompatible','event_rejected','usage_partial','observation_partial','monitor_paused','monitor_resumed','monitor_resume_failed','monitor_pause_failed']);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),integer=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const hash=(salt,kind,x)=>createHmac('sha256',salt).update(kind+'\0'+x).digest('hex');
const nullableKey=x=>x===null||hex(x);const abi=x=>x===null||integer(x)&&x<1000000;
const rowKeys=['record_key','source','kind','time_ms','first_ms','actor','from','to','task_key','session_key','project_key','repeat','expected_abi','actual_abi'];
function validRow(r){
 if(!exact(r,rowKeys)||!hex(r.record_key)||!integer(r.time_ms)||!integer(r.first_ms)||r.first_ms>r.time_ms||
 ![r.task_key,r.session_key,r.project_key].every(nullableKey)||!integer(r.repeat)||r.repeat<1||r.repeat>1000000||!abi(r.expected_abi)||!abi(r.actual_abi))return false;
 if(r.source==='runtime_metadata')return taskKinds.has(r.kind)&&modules.has(r.actor)&&r.from===null&&r.to===null&&hex(r.task_key)&&hex(r.session_key)&&r.project_key===null&&r.repeat===1&&r.expected_abi===null&&r.actual_abi===null;
 if(r.source==='orchestrator_report')return receiptKinds.has(r.kind)&&actors.has(r.actor)&&actors.has(r.from)&&actors.has(r.to)&&r.from!==r.to&&[r.from,r.to].includes(r.actor)&&hex(r.task_key)&&r.session_key===null&&r.project_key===null&&r.repeat===1&&r.expected_abi===null&&r.actual_abi===null;
 if(r.source==='diagnostic')return codes.has(r.kind)&&(r.actor===null||modules.has(r.actor))&&r.from===null&&r.to===null&&r.session_key===null&&(r.kind==='module_abi_mismatch'||r.expected_abi===null&&r.actual_abi===null);
 return false;
}
function cutoff(now,days,cleared){return Math.max(0,now-days*DAY,cleared);}
function sorted(rows){return [...rows].sort((a,b)=>b.time_ms-a.time_ms||a.record_key.localeCompare(b.record_key));}
export function historyProjection(snapshot,receiptSnapshot,salt,now=Date.now()){
 if(!integer(now))throw Error('INVALID_HISTORY_TIME');
 const rows=[];const base=(source,kind,time,actor,id)=>({record_key:hash(salt,'record',source+':'+id),source,kind,time_ms:time,first_ms:time,actor,from:null,to:null,task_key:null,session_key:null,project_key:null,repeat:1,expected_abi:null,actual_abi:null});
 const task=snapshot?.task_observation;
 // Only declared runtime metadata; public and synthetic fixtures do not become a real persistent archive.
 if(task?.evidence_class==='runtime_metadata'&&['current','partial'].includes(task.connection_state)){
  const capable=new Set(task.capable_modules||[]);
  for(const e of (Array.isArray(task.timeline)?task.timeline.slice(-2000):[])){
   if(!e||!capable.has(e.harness)||!modules.has(e.harness)||!taskKinds.has(e.kind)||![e.event_key,e.session_key,e.task_key].every(hex)||!integer(e.occurred_at_ms)||e.occurred_at_ms>now)continue;
   rows.push({...base('runtime_metadata',e.kind,e.occurred_at_ms,e.harness,e.harness+':'+e.event_key),task_key:hash(salt,'task',e.harness+':'+e.task_key),session_key:hash(salt,'session',e.harness+':'+e.session_key)});
  }
 }
 if(receiptSnapshot?.evidence==='authenticated_local_orchestrator_report'&&receiptSnapshot.state==='enabled'){
  for(const e of (Array.isArray(receiptSnapshot.events)?receiptSnapshot.events.slice(-2000):[])){
   if(!e||!hex(e.task_key)||!integer(e.sequence)||e.sequence<1||!integer(e.received_at_ms)||e.received_at_ms>now||!receiptKinds.has(e.kind)||![e.actor,e.from,e.to].every(x=>actors.has(x))||e.from===e.to||![e.from,e.to].includes(e.actor))continue;
   rows.push({...base('orchestrator_report',e.kind,e.received_at_ms,e.actor,e.task_key+':'+e.sequence),from:e.from,to:e.to,task_key:hash(salt,'receipt',e.task_key)});
  }
 }
 const log=snapshot?.diagnostic_log;
 for(const d of (Array.isArray(log?.entries)?log.entries.slice(-500):[])){
  const [e]=diagnosticView({entries:[d]}).rows;if(!e||!integer(d.first_ms)||d.first_ms>e.last_ms||e.last_ms>now||e.repeat>1000000)continue;
  const id=JSON.stringify([e.code,e.module_id,e.project_key,e.task_key,d.first_ms,e.expected_abi??null,e.actual_abi??null]);
  rows.push({...base('diagnostic',e.code,e.last_ms,e.module_id,id),first_ms:d.first_ms,repeat:e.repeat,project_key:e.project_key?hash(salt,'project',e.project_key):null,task_key:e.task_key?hash(salt,'diagnostic-task',e.task_key):null,expected_abi:e.expected_abi??null,actual_abi:e.actual_abi??null});
 }
 return rows.filter(validRow);
}
const eqPath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function safeDirectory(dir){const st=fs.lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink()||!eqPath(fs.realpathSync(dir),path.resolve(dir)))throw Error('UNSAFE_HISTORY_DIRECTORY');}
function safeFile(file,limit=MAX_BYTES){const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>limit||(process.platform!=='win32'&&(st.mode&0o077)!==0))throw Error('UNSAFE_HISTORY_FILE');return st;}
function mkdir(dir){try{fs.mkdirSync(dir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}safeDirectory(dir);}
function matches(a,b){return a.dev===b.dev&&a.ino===b.ino&&b.isFile()&&b.nlink===1;}
export class LocalHistory{
 #dir;#file;#lease;#leaseStat;#salt;#rows=[];#cleared=0;#activeFrom=0;#closed=false;#last='';
 constructor(base,days,{clock=Date.now}={}){
  if(!DAYS.has(days)||!path.isAbsolute(base)||typeof clock!=='function')throw Error('INVALID_HISTORY_RETENTION');
  this.days=days;this.clock=clock;safeDirectory(path.dirname(base));mkdir(base);
  this.#dir=path.join(base,'anonymous-history');mkdir(this.#dir);
  if(process.platform!=='win32'&&(fs.statSync(this.#dir).mode&0o077)!==0)throw Error('UNSAFE_HISTORY_PERMISSIONS');
  this.#file=path.join(this.#dir,'records.json');this.#lease=path.join(this.#dir,'writer.lock');
  let fd;try{fd=fs.openSync(this.#lease,'wx',0o600);this.#leaseStat=fs.fstatSync(fd);}finally{if(fd!==undefined)fs.closeSync(fd);}
  try{
   const now=this.clock();if(!integer(now))throw Error('INVALID_HISTORY_TIME');this.#activeFrom=now;
   this.#salt=randomBytes(32).toString('hex');
   // Existence is checked with lstat, not existsSync (which follows broken links).
   let st;try{st=safeFile(this.#file);}catch(e){if(e.code!=='ENOENT')throw e;}
   if(st){
    const f=fs.openSync(this.#file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));let doc;try{const opened=fs.fstatSync(f);if(!matches(st,opened)||opened.size>MAX_BYTES)throw Error('UNSAFE_HISTORY_FILE');const buf=Buffer.alloc(MAX_BYTES+1);let offset=0,n;while(offset<buf.length&&(n=fs.readSync(f,buf,offset,buf.length-offset,null))>0)offset+=n;if(offset>MAX_BYTES)throw Error('HISTORY_SIZE_LIMIT');doc=JSON.parse(buf.subarray(0,offset).toString('utf8'));}finally{fs.closeSync(f);}
    if(!exact(doc,['version','salt','cleared_before_ms','records'])||doc.version!==1||!hex(doc.salt)||!integer(doc.cleared_before_ms)||!Array.isArray(doc.records)||doc.records.length>LIMIT||!doc.records.every(validRow)||new Set(doc.records.map(r=>r.record_key)).size!==doc.records.length)throw Error('INVALID_HISTORY_ARCHIVE');
    this.#salt=doc.salt;this.#cleared=doc.cleared_before_ms;this.#rows=doc.records;
   }
   this.#prune(now);this.#write();
  }catch(e){this.close();throw e;}
 }
 #check(){if(this.#closed)throw Error('HISTORY_CLOSED');safeDirectory(this.#dir);if(process.platform!=='win32'&&(fs.statSync(this.#dir).mode&0o077)!==0)throw Error('UNSAFE_HISTORY_PERMISSIONS');if(!matches(this.#leaseStat,safeFile(this.#lease,0)))throw Error('HISTORY_LEASE_LOST');}
 #prune(now){if(!integer(now))throw Error('INVALID_HISTORY_TIME');this.#rows=sorted(this.#rows.filter(r=>r.time_ms>cutoff(now,this.days,this.#cleared)&&r.time_ms<=now)).slice(0,LIMIT);}
 #write(){
  this.#check();const body=JSON.stringify({version:1,salt:this.#salt,cleared_before_ms:this.#cleared,records:this.#rows})+'\n';
  if(Buffer.byteLength(body)>MAX_BYTES)throw Error('HISTORY_SIZE_LIMIT');if(body===this.#last)return;
  try{safeFile(this.#file);}catch(e){if(e.code!=='ENOENT')throw e;}
  const tmp=path.join(this.#dir,'.new-'+randomBytes(12).toString('hex'));let made=false;
  try{fs.writeFileSync(tmp,body,{mode:0o600,flag:'wx'});made=true;this.#check();try{safeFile(this.#file);}catch(e){if(e.code!=='ENOENT')throw e;}fs.renameSync(tmp,this.#file);made=false;this.#last=body;}finally{if(made)fs.unlinkSync(tmp);}
 }
 capture(snapshot,receipts){
  this.#check();const now=this.clock(),start=cutoff(now,this.days,this.#cleared);if(!integer(now))throw Error('INVALID_HISTORY_TIME');
  const map=new Map(this.#rows.map(r=>[r.record_key,r]));
  for(const r of historyProjection(snapshot,receipts,this.#salt,now)){if(r.first_ms<=this.#cleared||r.time_ms<=start||r.first_ms<this.#activeFrom)continue;const old=map.get(r.record_key);if(!old||r.source==='diagnostic'&&r.repeat>=old.repeat&&r.time_ms>=old.time_ms)map.set(r.record_key,r);}
  this.#rows=[...map.values()];this.#prune(now);this.#write();
 }
 view(){this.#check();this.#prune(this.clock());this.#write();return {retention:'local_opt_in',days:this.days,max_records:LIMIT,records:this.#rows.map(r=>({...r})),historical_only:true};}
 clear(){this.#check();const now=this.clock();if(!integer(now))throw Error('INVALID_HISTORY_TIME');this.#rows=[];this.#cleared=Math.max(this.#cleared,now);this.#write();return this.view();}
 close(){if(this.#closed)return;this.#closed=true;if(this.#leaseStat){try{safeDirectory(this.#dir);if(matches(this.#leaseStat,safeFile(this.#lease,0)))fs.unlinkSync(this.#lease);}catch{}}}
}
export function currentHistory(snapshot,receipts,now=Date.now()){return {retention:'memory_only',historical_only:true,records:sorted(historyProjection(snapshot,receipts,randomBytes(32),now)).slice(0,LIMIT)};}
