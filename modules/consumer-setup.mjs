// Consumer onboarding: a fixed official npm catalog, bounded plan, explicit
// confirmation, and isolated worker. Never executes user-provided commands.
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readOnlyCliCatalog} from './cli-help.mjs';
import {downloadPlan,officialMetadata} from './cli-download.mjs';
import {installPreflight} from './cli-install.mjs';
import {DeclarativeModuleStore} from './module-store.mjs';
import {RemoteProcessDlc} from './remote-process-dlc.mjs';
const registry='https://registry.npmjs.org',ids=new Set(['codex','dsh','kimi-code','minimax-code']);
const now=()=>Date.now(),same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function safeDir(p){const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!same(fs.realpathSync(p),p))throw Error('UNSAFE_LOCAL_RUNTIME');}
function safeRead(p,limit=65536){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>limit||!same(fs.realpathSync(p),p))throw Error('UNSAFE_LOCAL_RUNTIME');const f=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));try{const q=fs.fstatSync(f);if(q.ino!==s.ino||q.dev!==s.dev||q.size!==s.size||q.nlink!==1)throw Error('UNSAFE_LOCAL_RUNTIME');return fs.readFileSync(f);}finally{fs.closeSync(f);}}
const packageFor=id=>readOnlyCliCatalog({pathValue:''}).clis.find(x=>x.id===id);
function checkId(id){if(!ids.has(id))throw Error('UNKNOWN_CLI');return packageFor(id);}
const opaque=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const knownError=e=>{const s=String(e?.message||e);return /^[A-Z][A-Z0-9_]{1,95}$/.test(s)?s:'SETUP_UNAVAILABLE';};
export async function resolveLatest(id,fetchFn=fetch){
 const e=checkId(id),res=await fetchFn(registry+'/'+encodeURIComponent(e.package)+'/latest',{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(30000),headers:{Accept:'application/json'}});
 if(!res.ok||!res.body)throw Error('OFFICIAL_METADATA_UNAVAILABLE');
 let size=0;const chunks=[];for await(const c of res.body){size+=c.length;if(size>2*1024*1024)throw Error('OFFICIAL_METADATA_TOO_LARGE');chunks.push(Buffer.from(c));}
 const doc=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(doc?.name!==e.package)throw Error('OFFICIAL_PACKAGE_IDENTITY_MISMATCH');
 const plan=downloadPlan(id,doc.version);

 const exact=await officialMetadata(plan,fetchFn);if(doc.dist?.integrity!==exact.doc.dist.integrity)throw Error('OFFICIAL_METADATA_CHANGED');
 return {id,version:plan.version,package:plan.package,integrity:exact.doc.dist.integrity,release_channel:plan.version.includes('-')?'prerelease':'stable'};
}
function installedRecords(root,id){
 checkId(id);const store=path.join(root,'data','cli-runtime',id),results=[];
 if(!fs.existsSync(store))return results;
 try{
  for(const p of [root,path.join(root,'data'),path.join(root,'data','cli-runtime'),store])safeDir(p);
  for(const version of fs.readdirSync(store).slice(0,128)){
   try{
    const plan=downloadPlan(id,version),target=path.join(store,version);safeDir(target);
    const doc=JSON.parse(safeRead(path.join(target,'installation.json')).toString('utf8'));
    if(doc.schema_version!==1||doc.id!==id||doc.version!==version||doc.package!==plan.package||doc.platform!==process.platform||doc.arch!==process.arch||doc.status!=='installed_not_executed'||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(doc.integrity)||typeof doc.entrypoint!=='string'||!doc.entrypoint.startsWith('node_modules/'+plan.package+'/')||doc.entrypoint.includes('\\')||doc.entrypoint.split('/').some(x=>x==='..'||x==='.'))continue;
    const entry=path.resolve(target,doc.entrypoint);if(!entry.startsWith(target+path.sep))continue;
    const st=fs.lstatSync(entry);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>64*1024*1024||!same(fs.realpathSync(entry),entry))continue;const launchName=process.platform==='win32'?'Start-CLI.cmd':'Start-CLI.sh';let launcher=false;try{safeRead(path.join(target,launchName),8192);launcher=true;}catch{}results.push({version,status:'local_install_record_unverified',launcher});
   }catch{}
  }
 }catch{}
 return results;
}
// The UI may only enable a fixed, hash-pinned declarative module. A missing
// module distribution is never fetched from a URL supplied by a browser.
function processStore(root){const options=process.platform==='win32'?{index:JSON.parse(fs.readFileSync(new URL('./release-index-windows-v1.json',import.meta.url),'utf8'))}:{};return new DeclarativeModuleStore(path.join(root,'data','modules'),options);}
function moduleInfo(root,id){
 if(id==='codex')return {state:'builtin'};
 try{
  const store=processStore(root),entry=store.entry(id),state=store.status(id).state;
  if(state==='installed_disabled')return {state,store,entry};
  const parent=path.dirname(root),folder=path.join(parent,'process-dlc'),source=path.join(folder,entry.filename);
  if(state==='not_installed'){safeDir(parent);safeDir(folder);const bytes=safeRead(source);store.check(bytes,id);return {state:'bundled_available',store,entry,bytes};}
  return {state,store,entry};
 }catch{return {state:'not_available_or_unsafe'};}
}
// Respect a locally configured credential-free network proxy. Never pass
// proxy passwords, npm tokens, generic environment variables or arbitrary
// flags from the browser. CA file is an existing local certificate path.
export function consumerNetwork(env=process.env){
 const safeProxy=value=>{if(typeof value!=='string'||value.length>512)return null;try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?u.href:null;}catch{return null;}};
 const proxy=safeProxy(env.HTTPS_PROXY)||safeProxy(env.https_proxy)||safeProxy(env.HTTP_PROXY)||safeProxy(env.http_proxy);
 let caFile=null;for(const p of [env.NODE_EXTRA_CA_CERTS,env.SSL_CERT_FILE]){if(typeof p==='string'&&path.isAbsolute(p)){try{const real=fs.realpathSync(p),st=fs.lstatSync(real);if(st.isFile()&&!st.isSymbolicLink()&&st.size<=2*1024*1024){caFile=real;break;}}catch{}}}
 const workerEnv=Object.fromEntries(Object.entries(env).filter(([k])=>['PATH','SystemRoot','WINDIR','SystemDrive','ComSpec','LANG','LC_ALL','TZ'].includes(k)));
 if(proxy){workerEnv.HTTPS_PROXY=proxy;workerEnv.HTTP_PROXY=proxy;workerEnv.NODE_USE_ENV_PROXY='1';}
 if(caFile)workerEnv.NODE_EXTRA_CA_CERTS=caFile;
 return {proxy,caFile,workerEnv};
}
function makeWorker({root,id,version,integrity,mode,onMessage,onDone}){
 const network=consumerNetwork();
 const worker=new Worker(new URL('../scripts/consumer-install-worker.mjs',import.meta.url),{workerData:{root,id,version,integrity,mode,proxy:network.proxy,caFile:network.caFile},env:network.workerEnv,stdout:true,stderr:true});
 // Discard all vendor/npm streams, even on an unexpected worker exception.
 worker.stdout.resume();worker.stderr.resume();worker.on('message',onMessage);worker.on('error',()=>onDone('SETUP_WORKER_FAILED'));worker.on('exit',code=>onDone(code===0?null:'SETUP_WORKER_FAILED'));
 return worker;
}
export class ConsumerSetup{
 constructor(root,{fetchFn=fetch,clock=now,preflight=installPreflight,workerFactory=makeWorker,enableModule=null,onStart=null,configureScope=null,reopenScope=null,preferences=null,canRemove=null,remoteFactory=null,catalog=readOnlyCliCatalog,officialHelpOnly=false}={}){
  this.root=path.resolve(root);safeDir(this.root);this.officialOnly=officialHelpOnly===true||fs.existsSync(path.join(this.root,'tools','node','CLI-GRAPH-NODE-ONLY.txt'));this.fetchFn=fetchFn;this.clock=clock;this.preflight=preflight;this.workerFactory=workerFactory;this.enableModule=enableModule;this.onStart=onStart;this.configureScope=configureScope;this.reopenScope=reopenScope;this.preferences=preferences;this.canRemove=canRemove;this.remoteFactory=remoteFactory||((store)=>new RemoteProcessDlc(store,{fetchFn:this.fetchFn}));this.preferenceState=preferences?'not_saved':'session_only';this.guided=null;this.catalog=catalog;this.cachedEntries=null;this.cacheAt=0;this.plans=new Map();this.job=null;this.preparing=false;this.started=false;this.lastError=null;
 }
 restore(){if(!this.preferences||!this.configureScope)return;
  let selected;try{selected=this.preferences.read();}catch{this.preferenceState='unavailable';this.configureScope([]);return;}
  if(selected===null)return;
  const enabled=selected.filter(id=>['builtin','installed_disabled'].includes(moduleInfo(this.root,id).state));
  this.configureScope(enabled);this.started=true;this.guided={selected:[...selected],enabled,unavailable:selected.filter(id=>!enabled.includes(id))};this.preferenceState='remembered';
 }
 rememberSelection(){if(!this.preferences||!this.guided)return;try{this.preferences.save(this.guided.selected);this.preferenceState='saved';}catch{this.preferenceState='unavailable';}}
 reopen(){if(!this.started||this.preparing||this.job?.running||typeof this.reopenScope!=='function')throw Error('GUIDE_REOPEN_UNAVAILABLE');
  this.reopenScope();this.started=false;this.plans.clear();this.cachedEntries=null;return this.snapshot();
 }
 start(){if(this.started)return this.snapshot();this.started=true;
  if(typeof this.enableModule==='function')for(const e of this.catalog().clis.filter(e=>ids.has(e.id)&&e.id!=='codex')){try{const m=moduleInfo(this.root,e.id);if(m.state==='installed_disabled'||m.state==='bundled_available'&&e.launcher_status==='launcher_found_version_unverified')this.enable(e.id);}catch(e){this.lastError=knownError(e);}}
  try{this.onStart?.();}catch(e){this.started=false;throw Error('OBSERVATION_MODULE_START_FAILED');}
  this.cachedEntries=null;return this.snapshot();}
 // Guided entry explicitly selects observational modules, never vendor login or
 // execution. A missing adapter is reported without blocking the empty shell.
 startGuided(selected){
  if(!Array.isArray(selected)||selected.length>ids.size||new Set(selected).size!==selected.length||selected.some(id=>!ids.has(id)))throw Error('INVALID_GUIDED_SCOPE');
  if(typeof this.configureScope!=='function')throw Error('GUIDED_SCOPE_UNAVAILABLE');
  if(this.started)return this.snapshot();
  const enabled=[],unavailable=[];
  for(const id of selected)try{
   const info=moduleInfo(this.root,id);
   if(info.state==='bundled_available')info.store.install(id,info.bytes);
   else if(!['builtin','installed_disabled'].includes(info.state))throw Error('OPTIONAL_MODULE_NOT_AVAILABLE');
   enabled.push(id);
  }catch{unavailable.push(id);}
  try{this.configureScope(enabled);if(enabled.length)this.onStart?.();}catch{throw Error('OBSERVATION_MODULE_START_FAILED');}
  this.started=true;this.guided={selected:[...selected],enabled,unavailable};this.rememberSelection();this.cachedEntries=null;return this.snapshot();
 }
 snapshot(){
  if(!this.cachedEntries||this.clock()-this.cacheAt>=3000){this.cachedEntries=this.catalog().clis.filter(e=>ids.has(e.id)).map(e=>({id:e.id,name:e.name,package:e.package,official_help:e.url,launcher_status:e.launcher_status,installed:installedRecords(this.root,e.id),module:moduleInfo(this.root,e.id).state,remote_dlc:this.remotePlan(e.id)}));this.cacheAt=this.clock();}
  return {enabled:true,installation_mode:this.officialOnly?'official_help_only':'isolated_install',started:this.started,guide_supported:typeof this.configureScope==='function',guide_reopen_supported:typeof this.reopenScope==='function',preference_state:this.preferenceState,guide:this.guided?structuredClone(this.guided):null,preparing:this.preparing,job:this.job?{...this.job.public,running:this.job.running}:null,entries:structuredClone(this.cachedEntries),last_error:this.lastError};
 }
 remotePlan(id){
  if(id==='codex')return null;
  try{const store=processStore(this.root);return this.remoteFactory(store).plan(id);}catch{return {id,available:false,state:'not_available_or_unsafe',reason:'unavailable'};}
 }
 async downloadModule(id){
  checkId(id);if(id==='codex'||!this.started||this.preparing||this.job?.running)throw Error('SETUP_BUSY_OR_UNAVAILABLE');
  const local=moduleInfo(this.root,id);if(local.state==='bundled_available')throw Error('DLC_LOCAL_BUNDLE_AVAILABLE');
  this.preparing=true;this.cachedEntries=null;try{return await this.remoteFactory(processStore(this.root)).install(id);}catch(e){this.lastError=knownError(e);throw Error(this.lastError);}finally{this.preparing=false;this.cachedEntries=null;}
 }
 removeModule(id){
  checkId(id);if(id==='codex'||!this.started||this.preparing||this.job?.running||!this.canRemove?.(id))throw Error('DLC_REMOVE_REQUIRES_PAUSED_DISABLED');
  const store=processStore(this.root);if(store.status(id).state!=='installed_disabled')throw Error('DLC_REMOVE_NOT_VERIFIED');
  const removed=store.uninstall(id);if(removed&&this.guided){this.guided.selected=this.guided.selected.filter(x=>x!==id);this.guided.enabled=this.guided.enabled.filter(x=>x!==id);this.guided.unavailable=this.guided.unavailable.filter(x=>x!==id);this.rememberSelection();}
  this.cachedEntries=null;return {id,removed};
 }
 async prepare(id){
  checkId(id);if(!this.started||this.preparing||this.job?.running)throw Error('SETUP_BUSY_OR_NOT_STARTED');
  if(this.officialOnly)throw Error('NPM11_RUNTIME_REQUIRED');
  if(this.catalog().clis.find(e=>e.id===id)?.launcher_status==='launcher_found_version_unverified')throw Error('CLI_ALREADY_FOUND');
  this.preparing=true;this.lastError=null;this.plans.clear();
  try{
   const latest=await resolveLatest(id,this.fetchFn);if(installedRecords(this.root,id).some(x=>x.version===latest.version))throw Error('CLI_VERSION_ALREADY_INSTALLED');
   const assessment=await this.preflight({id,version:latest.version,root:this.root,fetchFn:this.fetchFn});
   const compatible=assessment.compatible===true&&assessment.disk_ok===true;
   const key=randomBytes(32).toString('hex'),plan={...latest,key,expires:this.clock()+5*60*1000,compatible,assessment:{engine_ok:assessment.engine_ok,os_ok:assessment.os_ok,arch_ok:assessment.arch_ok,disk_ok:assessment.disk_ok,engine_range:typeof assessment.engine_range==='string'?assessment.engine_range.slice(0,256):null,node_version:assessment.node_version}};
   if(compatible)this.plans.set(key,plan);
   return {...plan,integrity:undefined,key:compatible?key:null};
  }catch(e){this.lastError=knownError(e);throw Error(this.lastError);}finally{this.preparing=false;}
 }
 enable(id){
  checkId(id);if(!this.started||this.preparing||this.job?.running||typeof this.enableModule!=='function')throw Error('SETUP_BUSY_OR_UNAVAILABLE');
  if(id==='codex'){this.enableModule(id);this.rememberAdded(id);this.cachedEntries=null;return {id,state:'enabled'};}
  const info=moduleInfo(this.root,id);
  if(info.state==='bundled_available')info.store.install(id,info.bytes);
  else if(info.state!=='installed_disabled')throw Error('OPTIONAL_MODULE_NOT_AVAILABLE');
  this.enableModule(id);this.rememberAdded(id);this.cachedEntries=null;return {id,state:'enabled'};
 }
 rememberAdded(id){if(!this.guided)return;this.guided.selected=[...new Set([...this.guided.selected,id])];this.guided.enabled=[...new Set([...this.guided.enabled,id])];this.guided.unavailable=this.guided.unavailable.filter(x=>x!==id);this.rememberSelection();}
 begin(key){
  if(!this.started||this.job?.running||this.preparing||!opaque(key))throw Error('SETUP_BUSY_OR_CONFIRMATION_REQUIRED');
  if(this.officialOnly)throw Error('NPM11_RUNTIME_REQUIRED');
  const p=this.plans.get(key);this.plans.clear();
  if(!p||p.expires<=this.clock()||!p.compatible)throw Error('SETUP_PLAN_EXPIRED_OR_INVALID');
  return this.#run(p,'install');
 }
 openDirectory(id,version){
  checkId(id);if(!this.started||!installedRecords(this.root,id).some(x=>x.version===version))throw Error('LOCAL_INSTALL_NOT_FOUND');
  const target=path.join(this.root,'data','cli-runtime',id,version);safeDir(target);
  const cmd=process.platform==='win32'?'explorer.exe':process.platform==='linux'?'xdg-open':null;
  if(!cmd)throw Error('OPEN_DIRECTORY_UNSUPPORTED');
  const child=spawn(cmd,[target],{stdio:'ignore',shell:false,detached:true,windowsHide:false});child.once('error',()=>{this.lastError='OPEN_DIRECTORY_FAILED';});child.unref();
  return {id,version,status:'directory_open_requested'};
 }
 verify(id,version){
  checkId(id);if(!this.started||this.preparing||this.job?.running||!installedRecords(this.root,id).some(x=>x.version===version))throw Error('LOCAL_INSTALL_NOT_FOUND_OR_BUSY');
  return this.#run({id,version},'verify');
 }
 #run(p,mode){
  const job={running:true,public:{id:p.id,version:p.version,mode,state:'preparing',error:null}};this.job=job;
  const done=error=>{if(!job.running)return;job.running=false;this.cachedEntries=null;job.public.state=error?'failed':job.public.state==='installed_not_executed'||job.public.state==='version_verified_no_model'||job.public.state==='version_not_verified_manual_setup_required'?job.public.state:'failed';job.public.error=error|| (job.public.state==='failed'?'SETUP_WORKER_FAILED':null);
   if(!error&&mode==='install'&&job.public.state==='installed_not_executed'&&p.id!=='codex'&&typeof this.enableModule==='function'){
    try{const m=moduleInfo(this.root,p.id);if(['bundled_available','installed_disabled'].includes(m.state))this.enable(p.id);else job.public.observation_note='OPTIONAL_MODULE_NOT_AVAILABLE';}catch(e){job.public.observation_note=knownError(e);}
   }
  };
  try{
   job.worker=this.workerFactory({root:this.root,id:p.id,version:p.version,integrity:p.integrity,mode,onMessage:m=>{
    if(this.job!==job||!job.running||!m||typeof m!=='object')return;
    if(['downloading','checking','installing','verifying','installed_not_executed','version_verified_no_model','version_not_verified_manual_setup_required'].includes(m.state))job.public.state=m.state;
    else if(m.state==='failed')done(knownError(m.error));
   },onDone:done});
  }catch(e){done(knownError(e));}
  return {...job.public};
 }
}
