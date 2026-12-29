// Windows framework-dependent IL assemblies: fixed local trust index, exact
// inventory, no hooks or network. The user's .NET runtime is a prerequisite.
import fs from 'node:fs';import path from 'node:path';import {createHash,randomUUID} from 'node:crypto';
const vendorIds=['codex','dsh','kimi-code','minimax-code'],optional=vendorIds.slice(1),platform='win32-x64';
const exe=id=>'GraphSession-'+id+'.dll';
const runtimeFiles=id=>[exe(id),'GraphSession-'+id+'.deps.json','GraphSession-'+id+'.runtimeconfig.json',...(['codex','dsh'].includes(id)?['ZstdSharp.dll']:[])].sort();
const packageFiles=id=>[...runtimeFiles(id),'manifest.json','README.txt','SHA256SUMS.txt','AgentSpeed-MIT.txt',...(['codex','dsh'].includes(id)?['ZstdSharp-MIT.txt']:[])].sort();
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const hash=b=>createHash('sha256').update(b).digest('hex');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
export {runtimeFiles as windowsRuntimeFiles,packageFiles as windowsPackageFiles};
export function validateWindowsSessionIndex(doc){
 if(!exact(doc,['schema_version','channel','platform','builtin','companions'])||doc.schema_version!==1||doc.channel!=='private-windows-session-preview-pinned'||doc.platform!==platform||!Array.isArray(doc.companions)||doc.companions.length!==optional.length)throw Error('INVALID_WINDOWS_SESSION_INDEX');
 function entry(p,id,builtin){
  const names=builtin?runtimeFiles(id):packageFiles(id);
  if(!exact(p,['id','version','entrypoint','files'])||p.id!==id||!/^0\.\d+\.\d+-dev$/.test(p.version)||p.entrypoint!==exe(id)||!Array.isArray(p.files)||p.files.length!==names.length||JSON.stringify(p.files.map(x=>x.path).sort())!==JSON.stringify(names))throw Error('INVALID_WINDOWS_SESSION_ENTRY');
  for(const f of p.files)if(!exact(f,['path','size','sha256'])||!Number.isSafeInteger(f.size)||f.size<1||f.size>4*1024*1024||typeof f.sha256!=='string'||! /^[a-f0-9]{64}$/.test(f.sha256))throw Error('INVALID_WINDOWS_SESSION_FILE');
 }
 entry(doc.builtin,'codex',true);
 for(const id of optional){const matches=doc.companions.filter(p=>p?.id===id);if(matches.length!==1)throw Error('INVALID_WINDOWS_SESSION_MODULES');entry(matches[0],id,false);}
 return structuredClone(doc);
}
function dir(p){const st=fs.lstatSync(p);if(st.isSymbolicLink()||!st.isDirectory()||!same(fs.realpathSync(p),p))throw Error('UNSAFE_WINDOWS_SESSION_DIR');}
function ancestor(p){let current=p;while(!fs.existsSync(current)){const up=path.dirname(current);if(up===current)throw Error('UNSAFE_WINDOWS_SESSION_DIR');current=up;}dir(current);}
function verifiedRead(file,e){
 const st=fs.lstatSync(file);if(st.isSymbolicLink()||!st.isFile()||st.nlink!==1||st.size!==e.size||!same(fs.realpathSync(file),file))throw Error('UNSAFE_WINDOWS_SESSION_FILE');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 try{const now=fs.fstatSync(fd);if(now.dev!==st.dev||now.ino!==st.ino||now.nlink!==1||now.size!==e.size)throw Error('WINDOWS_SESSION_CHANGED');
  const b=Buffer.alloc(e.size);let at=0;while(at<b.length){const n=fs.readSync(fd,b,at,b.length-at,at);if(n<=0)throw Error('WINDOWS_SESSION_CHANGED');at+=n;}if(fs.readSync(fd,Buffer.alloc(1),0,1,at)!==0||hash(b)!==e.sha256)throw Error('WINDOWS_SESSION_DIGEST_MISMATCH');
  if(e.path.endsWith('.dll')){if(b.length<128||b[0]!==0x4d||b[1]!==0x5a)throw Error('INVALID_MANAGED_PE');const off=b.readUInt32LE(0x3c);if(off<64||off+4>b.length||b.readUInt32LE(off)!==0x4550)throw Error('INVALID_MANAGED_PE');}
  return b;
 }finally{fs.closeSync(fd);}
}
function inventory(p,names){dir(p);const actual=fs.readdirSync(p,{withFileTypes:true});if(actual.some(e=>!e.isFile()||e.isSymbolicLink())||JSON.stringify(actual.map(e=>e.name).sort())!==JSON.stringify(names))throw Error('WINDOWS_SESSION_PACKAGE_INVENTORY');}
function bundled(){return validateWindowsSessionIndex(JSON.parse(fs.readFileSync(new URL('./windows-session-index-v1.json',import.meta.url),'utf8')));}
export class WindowsSessionStore{
 constructor(root,{index=bundled(),runtimePlatform=process.platform+'-'+process.arch}={}){this.root=path.resolve(root);this.store=path.join(this.root,'data','windows-session');this.index=validateWindowsSessionIndex(index);this.platform=runtimePlatform;dir(this.root);ancestor(this.store);}
 assertPlatform(){if(this.platform!==platform||process.platform+'-'+process.arch!==platform)throw Error('WINDOWS_SESSION_INCOMPATIBLE_PLATFORM');}
 entry(id){if(!optional.includes(id))throw Error('UNKNOWN_WINDOWS_SESSION_DLC');return this.index.companions.find(p=>p.id===id);}
 target(id){this.entry(id);return path.join(this.store,id);}
 builtinDir(){return path.join(this.root,'build','isolated-windows','codex');}
 verifyBuiltin(){this.assertPlatform();const p=this.index.builtin,d=this.builtinDir();inventory(d,runtimeFiles('codex'));for(const f of p.files)verifiedRead(path.join(d,f.path),f);return path.join(d,p.entrypoint);}
 verifyInstalled(id){this.assertPlatform();const p=this.entry(id),d=this.target(id);ancestor(this.store);inventory(d,runtimeFiles(id));for(const f of p.files.filter(x=>runtimeFiles(id).includes(x.path)))verifiedRead(path.join(d,f.path),f);return path.join(d,p.entrypoint);}
 status(id){const e=this.entry(id);if(this.platform!==platform||process.platform+'-'+process.arch!==platform)return {id,state:'incompatible_platform',version:e.version};try{this.verifyInstalled(id);return {id,state:'installed_disabled',version:e.version};}catch(e){return {id,state:e.code==='ENOENT'?'not_installed':'corrupt_or_unsafe',version:this.entry(id).version};}}
 list(){return optional.map(id=>this.status(id));}
 install(id,packageDir){this.assertPlatform();const p=this.entry(id),source=path.resolve(packageDir);inventory(source,packageFiles(id));const files=new Map(p.files.map(f=>[f.path,verifiedRead(path.join(source,f.path),f)]));
  const target=this.target(id);ancestor(this.store);if(fs.existsSync(target)){this.verifyInstalled(id);return {id,status:'already_installed',version:p.version};}
  fs.mkdirSync(this.store,{recursive:true});dir(this.store);
  const stage=path.join(this.store,'.stage-'+randomUUID());fs.mkdirSync(stage);
  try{for(const name of runtimeFiles(id))fs.writeFileSync(path.join(stage,name),files.get(name),{flag:'wx'});inventory(stage,runtimeFiles(id));fs.renameSync(stage,target);}
  finally{if(fs.existsSync(stage)){for(const n of runtimeFiles(id))if(fs.existsSync(path.join(stage,n)))fs.unlinkSync(path.join(stage,n));fs.rmdirSync(stage);}}
  this.verifyInstalled(id);return {id,status:'installed_disabled',version:p.version};
 }
 uninstall(id){this.assertPlatform();const target=this.target(id);ancestor(this.store);if(!fs.existsSync(target))return false;inventory(target,runtimeFiles(id));const retired=path.join(this.store,'.removing-'+id+'-'+randomUUID());fs.renameSync(target,retired);try{inventory(retired,runtimeFiles(id));for(const n of runtimeFiles(id))fs.unlinkSync(path.join(retired,n));fs.rmdirSync(retired);}catch{throw Error('WINDOWS_SESSION_REMOVED_CLEANUP_PENDING');}return true;}
}
