// Explicit local npm installation with no lifecycle scripts or global changes.
// The user chooses the exact official version and Node runtime. This is not a
// sandbox for third-party code: no-model version execution is a separate opt-in.
import fs from 'node:fs';import path from 'node:path';import {createHash,randomUUID} from 'node:crypto';import {spawnSync} from 'node:child_process';import {createRequire} from 'node:module';
import {downloadPlan,officialMetadata} from './cli-download.mjs';import {readOnlyCliCatalog} from './cli-help.mjs';
const registry='https://registry.npmjs.org',maxArchive=128*1024*1024,maxLock=16*1024*1024,maxFiles=60000,maxInstalled=768*1024*1024,minFree=2*1024*1024*1024;
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const inside=(base,p)=>same(p,base)||p.toLowerCase().startsWith((base+path.sep).toLowerCase())&&(process.platform==='win32'||p.startsWith(base+path.sep));
function dir(p){const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!same(fs.realpathSync(p),p))throw Error('UNSAFE_INSTALL_DIRECTORY');}
function ensure(p){if(fs.existsSync(p)){dir(p);return;}const parent=path.dirname(p);if(parent===p)throw Error('UNSAFE_INSTALL_DIRECTORY');ensure(parent);fs.mkdirSync(p);dir(p);}
function file(p,max){const s=fs.lstatSync(p);if(s.isSymbolicLink()||!s.isFile()||s.nlink!==1||s.size<0||s.size>max||!same(fs.realpathSync(p),p))throw Error('UNSAFE_INSTALL_FILE');return s;}
function bytes(p,max){const s=file(p,max),fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));try{const st=fs.fstatSync(fd);if(st.ino!==s.ino||st.dev!==s.dev||st.size!==s.size||st.nlink!==1)throw Error('INSTALL_FILE_CHANGED');const b=Buffer.alloc(s.size);let at=0;while(at<b.length){const n=fs.readSync(fd,b,at,b.length-at,at);if(n<=0)throw Error('INSTALL_FILE_CHANGED');at+=n;}if(fs.readSync(fd,Buffer.alloc(1),0,1,at)!==0)throw Error('INSTALL_FILE_CHANGED');return b;}finally{fs.closeSync(fd);}}
const sha512=b=>'sha512-'+createHash('sha512').update(b).digest('base64');
const sha256=b=>createHash('sha256').update(b).digest('hex');
const validIntegrity=x=>typeof x==='string'&&/^sha512-[A-Za-z0-9+/]{86}==$/.test(x);
function runtimeNode(){const node=fs.realpathSync(process.execPath);return {node,bin:path.dirname(node)};}
function toolchain(){
 const {node,bin}=runtimeNode();
 if(fs.existsSync(path.join(bin,'CLI-GRAPH-NODE-ONLY.txt')))throw Error('NPM11_RUNTIME_REQUIRED');
 const candidates=[path.join(bin,'node_modules','npm'),path.join(bin,'..','lib','node_modules','npm')].map(p=>path.resolve(p));
 // Homebrew keeps npm under the prefix, outside the versioned Node keg.
 if(process.platform==='darwin'){
  for(const prefix of ['/opt/homebrew','/usr/local']){
   if(bin.startsWith(prefix+'/Cellar/node/'))candidates.push(path.join(prefix,'lib','node_modules','npm'));
  }
 }
 const npmRoot=candidates.find(p=>fs.existsSync(path.join(p,'bin','npm-cli.js')));
 if(!npmRoot)throw Error('NPM11_RUNTIME_REQUIRED');
 dir(npmRoot);const cli=path.join(npmRoot,'bin','npm-cli.js');file(cli,256*1024);
 const meta=JSON.parse(bytes(path.join(npmRoot,'package.json'),256*1024).toString('utf8'));
 if(meta.name!=='npm'||typeof meta.version!=='string'||!/^\d+\.\d+\.\d+/.test(meta.version)||Number(meta.version.split('.')[0])<11)throw Error('NPM11_RUNTIME_REQUIRED');
 // Fail closed if the installed npm does not understand dependency type gates.
 const config=bytes(path.join(npmRoot,'node_modules','@npmcli','config','lib','definitions','definitions.js'),1024*1024).toString('utf8');
 for(const k of ['allow-directory','allow-file','allow-git','allow-remote'])if(!config.includes("'"+k+"'"))throw Error('NPM_DEPENDENCY_GATES_REQUIRED');
 const req=createRequire(cli),semverPath=fs.realpathSync(req.resolve('semver'));
 if(!inside(npmRoot,semverPath))throw Error('NPM_SEMVER_UNAVAILABLE');
 return {node,bin,npmRoot,cli,version:meta.version,semver:req('semver')};
}
function allowedPlatform(list,v){
 if(list===undefined)return true;
 if(!Array.isArray(list)||list.some(x=>typeof x!=='string'))return false;
 if(list.includes('!'+v))return false;
 const positive=list.filter(x=>!x.startsWith('!'));return !positive.length||positive.includes(v)||positive.includes('any');
}
function safeBin(raw){
 if(typeof raw==='string'&&raw.startsWith('./'))raw=raw.slice(2);
 if(typeof raw!=='string'||raw.length<1||raw.length>200||raw.includes('\\')||raw.includes(':')||raw.startsWith('/')||raw.split('/').some(x=>!x||x==='..'||x==='.')||!raw.split('/').every(x=>/^[A-Za-z0-9._-]+$/.test(x)))return null;
 return raw;
}
export function assessPackage(plan,doc,{nodeVersion=process.version,platform=process.platform,arch=process.arch,semver=toolchain().semver}={}){
 const entry=readOnlyCliCatalog({pathValue:''}).clis.find(x=>x.id===plan.id);
 const range=doc.engines?.node??null;
 const engineOk=range===null||typeof range==='string'&&range.length<=256&&semver.validRange(range)!==null&&semver.satisfies(nodeVersion,range);
 const osOk=allowedPlatform(doc.os,platform),archOk=allowedPlatform(doc.cpu,arch),libcOk=doc.libc===undefined;
 const rawBin=typeof doc.bin==='string'?doc.bin:doc.bin?.[entry.command],bin=safeBin(rawBin);
 return {id:plan.id,package:plan.package,version:plan.version,node_version:nodeVersion,engine_range:typeof range==='string'?range:null,platform,architecture:arch,engine_ok:engineOk,os_ok:osOk,arch_ok:archOk,libc_requires_manual:!libcOk,entrypoint:bin,compatible:engineOk&&osOk&&archOk&&libcOk&&!!bin,
  install_scripts:'disabled',official_help:plan.official_help};
}
function diskSpace(base){try{const v=fs.statfsSync(base,{bigint:true}),n=v.bavail*v.bsize;return {disk_available_bytes:n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null,min_free_bytes:minFree,disk_ok:n>=BigInt(minFree)};}catch{return {disk_available_bytes:null,min_free_bytes:minFree,disk_ok:false};}}
export async function installPreflight({id,version,root,fetchFn=fetch}){
 const plan=downloadPlan(id,version),tc=toolchain(),{doc}=await officialMetadata(plan,fetchFn);
 const assessment=assessPackage(plan,doc,{semver:tc.semver});const base=path.resolve(root);dir(base);
 const archive=path.join(base,'data','downloads',plan.filename);
 let downloaded=false;
 if(fs.existsSync(archive)){const b=bytes(archive,maxArchive);downloaded=sha512(b)===doc.dist.integrity;if(!downloaded)throw Error('PACKAGE_INTEGRITY_MISMATCH');}
 const disk=diskSpace(base);return {...assessment,...disk,npm_version:tc.version,download_verified:downloaded,install_location:'data/cli-runtime/'+id+'/'+version,confirmation_required:true,ready_to_install:assessment.compatible&&downloaded&&disk.disk_ok};
}
function envFor(tc,home,tmp){
 const env={PATH:tc.bin,HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,XDG_CONFIG_HOME:home,XDG_DATA_HOME:home,XDG_CACHE_HOME:home,TMP:tmp,TEMP:tmp,TMPDIR:tmp,LANG:'C',LC_ALL:'C',TZ:'UTC'};
 if(process.platform==='win32')for(const k of ['SystemRoot','WINDIR','SystemDrive','ComSpec'])if(process.env[k])env[k]=process.env[k];
 return env;
}
function explicitNetwork(proxy,caFile){
 const config={};
 if(proxy!==null&&proxy!==undefined){const u=new URL(proxy);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('EXPLICIT_PROXY_MUST_NOT_CONTAIN_CREDENTIALS');config.proxy=u.href;}
 if(caFile!==null&&caFile!==undefined){if(!path.isAbsolute(caFile))throw Error('CA_FILE_MUST_BE_ABSOLUTE');const p=fs.realpathSync(caFile);file(p,2*1024*1024);config.caFile=p;}
 return config;
}
function npmArgs(stage,network={}){
 return ['--prefix',stage,'--global=false','--userconfig',path.join(stage,'empty-user.npmrc'),'--globalconfig',path.join(stage,'empty-global.npmrc'),'--cache',path.join(stage,'cache'),'--registry',registry,'--ignore-scripts','--engine-strict','--no-audit','--no-fund','--no-progress','--workspaces=false','--omit=dev','--bin-links=false','--lockfile-version=3','--package-lock=true','--fetch-retries=1','--fetch-timeout=30000','--allow-directory=none','--allow-file=root','--allow-git=none','--allow-remote=none',...(network.proxy?['--https-proxy',network.proxy,'--proxy',network.proxy]:[]),...(network.caFile?['--cafile',network.caFile]:[])];
}
function npmRun(tc,stage,action,extra=[],network={}){
 const r=spawnSync(tc.node,[tc.cli,action,...extra,...npmArgs(stage,network)],{cwd:stage,env:{...envFor(tc,path.join(stage,'home'),path.join(stage,'tmp')),...(network.caFile?{NODE_EXTRA_CA_CERTS:network.caFile}:{})},windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:240000,maxBuffer:1024*1024});
 if(r.error||r.status!==0)throw Error('ISOLATED_NPM_'+action.toUpperCase()+'_FAILED');
}
export function validateInstallLock(doc,plan,integrity){
 if(doc?.lockfileVersion!==3||!doc.packages||typeof doc.packages!=='object'||Array.isArray(doc.packages))throw Error('INVALID_NPM_LOCK');
 const entries=Object.entries(doc.packages);if(entries.length<2||entries.length>2500)throw Error('NPM_LOCK_CAPACITY');
 const top='node_modules/'+plan.package,base=doc.packages[''],target=doc.packages[top];
 if(Object.keys(base?.dependencies??{}).length!==1||base?.dependencies?.[plan.package]!=='file:package.tgz'||target?.version!==plan.version||target?.resolved!=='file:package.tgz'||target?.integrity!==integrity)throw Error('ROOT_PACKAGE_LOCK_MISMATCH');
 for(const [key,p] of entries){
  if(key==='')continue;
  if(!key.startsWith('node_modules/')||key.includes('\\')||key.split('/').some(x=>!x||x==='..'||x==='.')||p?.link===true||!validIntegrity(p?.integrity))throw Error('UNTRUSTED_NPM_LOCK_ENTRY');
  if(key===top)continue;
  if(typeof p.resolved!=='string')throw Error('UNTRUSTED_NPM_LOCK_ENTRY');
  const u=new URL(p.resolved);if(u.origin!==registry||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('.tgz'))throw Error('UNTRUSTED_NPM_LOCK_URL');
 }
 return entries.length-1;
}
function inventory(base){
 dir(base);let count=0,total=0;const d=createHash('sha256');
 function walk(p,rel=''){
  dir(p);for(const e of fs.readdirSync(p,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name,'en'))){
   const n=rel?rel+'/'+e.name:e.name,q=path.join(p,e.name);
   if(e.isSymbolicLink())throw Error('INSTALLED_SYMLINK_REJECTED');
   if(e.isDirectory()){walk(q,n);continue;}
   const s=file(q,maxInstalled);if(++count>maxFiles||(total+=s.size)>maxInstalled)throw Error('INSTALL_INVENTORY_CAPACITY');
   const b=bytes(q,maxInstalled);d.update(JSON.stringify([n,s.size,sha256(b)])+'\n');
  }
 }
 walk(base);return {files:count,size_bytes:total,inventory_sha256:d.digest('hex')};
}
function runtimeTarget(root,id,version){
 const plan=downloadPlan(id,version),base=path.resolve(root);dir(base);
 return {plan,base,store:path.join(base,'data','cli-runtime',id),target:path.join(base,'data','cli-runtime',id,version)};
}
export async function installOfficialPackage({id,version,root,confirmed=false,fetchFn=fetch,proxy=null,caFile=null,expectedIntegrity=null}){
 if(confirmed!==true)throw Error('EXPLICIT_INSTALL_CONFIRMATION_REQUIRED');
 const network=explicitNetwork(proxy,caFile);
 const {plan,base,store,target}=runtimeTarget(root,id,version),tc=toolchain(),{doc}=await officialMetadata(plan,fetchFn),assessment=assessPackage(plan,doc,{semver:tc.semver});
 if(expectedIntegrity!==null&&doc.dist.integrity!==expectedIntegrity)throw Error('OFFICIAL_METADATA_CHANGED');
 if(!assessment.compatible)throw Error('CLI_DEPENDENCY_PREFLIGHT_FAILED');
 if(!diskSpace(base).disk_ok)throw Error('INSUFFICIENT_OR_UNVERIFIED_DISK_SPACE');
 const archive=bytes(path.join(base,'data','downloads',plan.filename),maxArchive);
 if(sha512(archive)!==doc.dist.integrity)throw Error('PACKAGE_INTEGRITY_MISMATCH');
 ensure(store);if(fs.existsSync(target))throw Error('CLI_VERSION_ALREADY_INSTALLED');
 const stage=path.join(store,'.stage-'+randomUUID());fs.mkdirSync(stage);let moved=false;
 try{
  for(const n of ['home','tmp','cache'])fs.mkdirSync(path.join(stage,n));
  for(const n of ['empty-user.npmrc','empty-global.npmrc'])fs.writeFileSync(path.join(stage,n),'',{flag:'wx'});
  fs.writeFileSync(path.join(stage,'package.tgz'),archive,{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(stage,'package.json'),JSON.stringify({name:'cli-graph-local-runtime',version:'1.0.0',private:true,dependencies:{[plan.package]:'file:package.tgz'}},null,2),{flag:'wx'});
  npmRun(tc,stage,'install',['--package-lock-only'],network);
  const lockPath=path.join(stage,'package-lock.json'),lockBytes=bytes(lockPath,maxLock);
  const dependencyCount=validateInstallLock(JSON.parse(lockBytes.toString('utf8')),plan,doc.dist.integrity);
  npmRun(tc,stage,'ci',[],network);
  if(!bytes(lockPath,maxLock).equals(lockBytes))throw Error('NPM_LOCK_CHANGED');
  const pkg=path.join(stage,'node_modules',...plan.package.split('/'));dir(pkg);
  const installed=JSON.parse(bytes(path.join(pkg,'package.json'),512*1024).toString('utf8'));
  const entry=readOnlyCliCatalog({pathValue:''}).clis.find(x=>x.id===plan.id);
  const localBin=safeBin(typeof installed.bin==='string'?installed.bin:installed.bin?.[entry.command]);
  if(installed.name!==plan.package||installed.version!==version||localBin!==assessment.entrypoint)throw Error('INSTALLED_PACKAGE_IDENTITY_MISMATCH');
  const bin=path.resolve(pkg,localBin);if(!inside(pkg,bin))throw Error('UNSAFE_INSTALLED_ENTRYPOINT');file(bin,64*1024*1024);
  const inv=inventory(path.join(stage,'node_modules'));
  const record={schema_version:1,id,version,package:plan.package,integrity:doc.dist.integrity,lock_sha256:sha256(lockBytes),node_version:process.version,platform:process.platform,arch:process.arch,entrypoint:'node_modules/'+plan.package+'/'+localBin,...inv,dependency_count:dependencyCount,install_scripts:'disabled',status:'installed_not_executed'};
  fs.writeFileSync(path.join(stage,'installation.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  // Only own newly created stage cache and isolated temporary directory.
  for(const n of ['cache','tmp']){const d=path.join(stage,n);dir(d);fs.rmSync(d,{recursive:true,force:true});}
  fs.renameSync(stage,target);moved=true;return {...record,location:'data/cli-runtime/'+id+'/'+version};
 }finally{
  if(!moved&&fs.existsSync(stage)){dir(stage);fs.rmSync(stage,{recursive:true,force:true});}
 }
}
export function resolveInstalledPackage({id,version,root}){
 const {plan,target}=runtimeTarget(root,id,version),tc=runtimeNode();dir(target);
 const record=JSON.parse(bytes(path.join(target,'installation.json'),64*1024).toString('utf8'));
 if(record.schema_version!==1||record.id!==id||record.version!==version||record.package!==plan.package||record.node_version!==process.version||record.platform!==process.platform||record.arch!==process.arch||!validIntegrity(record.integrity))throw Error('INSTALLED_RUNTIME_MISMATCH');
 const lock=bytes(path.join(target,'package-lock.json'),maxLock);if(sha256(lock)!==record.lock_sha256)throw Error('INSTALL_LOCK_CHANGED');
 validateInstallLock(JSON.parse(lock.toString('utf8')),plan,record.integrity);
 const inv=inventory(path.join(target,'node_modules'));if(inv.inventory_sha256!==record.inventory_sha256||inv.files!==record.files||inv.size_bytes!==record.size_bytes)throw Error('INSTALLED_INVENTORY_CHANGED');
 const pkg=path.join(target,'node_modules',...plan.package.split('/')),manifest=JSON.parse(bytes(path.join(pkg,'package.json'),512*1024).toString('utf8'));
 const entry=readOnlyCliCatalog({pathValue:''}).clis.find(x=>x.id===id),rel=safeBin(typeof manifest.bin==='string'?manifest.bin:manifest.bin?.[entry.command]);
 if(manifest.name!==plan.package||manifest.version!==version||!rel||record.entrypoint!=='node_modules/'+plan.package+'/'+rel||! /\.(?:js|cjs|mjs)$/.test(rel))throw Error('VERSION_CHECK_REQUIRES_OFFICIAL_MANUAL_ENTRYPOINT');
 const bin=path.resolve(pkg,rel);if(!inside(pkg,bin))throw Error('UNSAFE_INSTALLED_ENTRYPOINT');file(bin,64*1024*1024);
 return {tc,target,bin};
}
export function verifyInstalledPackage({id,version,root,confirmed=false}){
 if(confirmed!==true)throw Error('EXPLICIT_VERSION_EXECUTION_CONFIRMATION_REQUIRED');
 const {tc,target,bin}=resolveInstalledPackage({id,version,root});
 const temporary=path.join(target,'.verify-'+randomUUID());fs.mkdirSync(temporary);
 try{
  const result=spawnSync(tc.node,[bin,'--version'],{cwd:temporary,env:envFor(tc,temporary,temporary),shell:false,windowsHide:true,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:20000,maxBuffer:65536});
  const escaped=version.replace(/[.*+?^{}|[\]\\]/g,'\\$&');
  const matches=new RegExp('(?:^|[^0-9A-Za-z.-])'+escaped+'(?:$|[^0-9A-Za-z.-])').test(result.stdout||'');
  return {id,version,status:!result.error&&result.status===0&&matches?'version_verified_no_model':'version_not_verified_manual_setup_required',exit_code:result.status??null,version_matches:matches,model_task_requested:false};
 }finally{dir(temporary);fs.rmSync(temporary,{recursive:true,force:true});}
}
