// Pinned local native session companion installer. The packaged index is the
// trust root: a supplied manifest or SHA file is never sufficient on its own.
// No download, archive extraction, install hook, PATH edit or executable call.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
const platformHere=()=>process.platform+'-'+process.arch;
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const vendors=new Set(['dsh','kimi-code','minimax-code']),CODEX_EXE='build/codex-linux-session-adapter';
const exeFor=id=>'bin/'+id+'-linux-session-adapter';
const pkgFiles=id=>[exeFor(id),'libraries/AgentSpeed-MIT.txt','THIRD_PARTY_NOTICES.md','manifest.json','README.txt','SHA256SUMS.txt'].sort();
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const bounded=x=>Number.isSafeInteger(x)&&x>0&&x<=4*1024*1024;
function dirCheck(dir){
 const st=fs.lstatSync(dir);if(st.isSymbolicLink()||!st.isDirectory()||fs.realpathSync(dir)!==dir)throw Error('UNSAFE_NATIVE_SESSION_DIRECTORY');
}
function safeExistingAncestor(dir){let p=dir;while(!fs.existsSync(p)){const up=path.dirname(p);if(up===p)throw Error('UNSAFE_NATIVE_SESSION_DIRECTORY');p=up;}dirCheck(p);}
function readExact(file,entry,{privateMode=false}={}){
 const st=fs.lstatSync(file);
 if(st.isSymbolicLink()||!st.isFile()||st.nlink!==1||st.size!==entry.size||fs.realpathSync(file)!==file)throw Error('NATIVE_SESSION_FILE_UNSAFE_OR_SIZE');
 if(privateMode&&((st.mode&0o077)!==0||(st.mode&0o100)===0))throw Error('NATIVE_SESSION_FILE_PERMISSIONS');
 // O_NOFOLLOW + descriptor stat protects against file replacement during read.
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 try{const info=fs.fstatSync(fd);if(info.dev!==st.dev||info.ino!==st.ino||info.size!==entry.size||!info.isFile()||info.nlink!==1)throw Error('NATIVE_SESSION_FILE_CHANGED');
  const buf=Buffer.alloc(entry.size);let off=0;while(off<buf.length){const n=fs.readSync(fd,buf,off,buf.length-off,off);if(n<=0)throw Error('NATIVE_SESSION_FILE_CHANGED');off+=n;}
  if(fs.readSync(fd,Buffer.alloc(1),0,1,off)!==0||hash(buf)!==entry.sha256)throw Error('NATIVE_SESSION_DIGEST_MISMATCH');return buf;
 }finally{fs.closeSync(fd);}
}
function elf(buf){
 // 64-bit, little-endian ELF x86-64 executable/PIE; exact hash is primary.
 if(buf.length<64||!buf.subarray(0,4).equals(Buffer.from([0x7f,0x45,0x4c,0x46]))||buf[4]!==2||buf[5]!==1||buf[6]!==1||buf.readUInt16LE(18)!==62||![2,3].includes(buf.readUInt16LE(16)))throw Error('NATIVE_SESSION_INVALID_ELF');
}
export function validateNativeSessionIndex(doc){
 if(!exact(doc,['schema_version','channel','platform','codex_builtin','companions'])||doc.schema_version!==1||doc.channel!=='private-native-session-preview-pinned'||doc.platform!=='linux-x64'||!exact(doc.codex_builtin,['entrypoint','sha256','size'])||doc.codex_builtin.entrypoint!==CODEX_EXE||!digest(doc.codex_builtin.sha256)||!bounded(doc.codex_builtin.size)||!Array.isArray(doc.companions)||doc.companions.length<1||doc.companions.length>vendors.size)throw Error('INVALID_NATIVE_SESSION_INDEX');
 const seen=new Set();
 for(const p of doc.companions){
  if(!exact(p,['id','version','entrypoint','files'])||!vendors.has(p.id)||seen.has(p.id)||!/^0\.\d+\.\d+-dev$/.test(p.version)||p.entrypoint!==exeFor(p.id)||!Array.isArray(p.files)||p.files.length!==pkgFiles(p.id).length||JSON.stringify(p.files.map(f=>f.path).sort())!==JSON.stringify(pkgFiles(p.id)))throw Error('INVALID_NATIVE_SESSION_INDEX');
  seen.add(p.id);for(const f of p.files)if(!exact(f,['path','sha256','size'])||!digest(f.sha256)||!bounded(f.size))throw Error('INVALID_NATIVE_SESSION_INDEX');
 }
 if(!seen.has('dsh'))throw Error('INVALID_NATIVE_SESSION_INDEX');
 return structuredClone(doc);
}
function bundledIndex(){return validateNativeSessionIndex(JSON.parse(fs.readFileSync(new URL('./native-session-index-v1.json',import.meta.url),'utf8')));}
function inventory(dir,files,rel='',result=[]){
 dirCheck(dir);for(const d of fs.readdirSync(dir,{withFileTypes:true})){
  const key=rel?rel+'/'+d.name:d.name,p=path.join(dir,d.name);
  if(d.isSymbolicLink())throw Error('UNSAFE_NATIVE_SESSION_PACKAGE');
  if(d.isDirectory()){if(!files.some(f=>f.startsWith(key+'/')))throw Error('UNEXPECTED_NATIVE_SESSION_PACKAGE_FILE');inventory(p,files,key,result);}
  else if(d.isFile()){if(!files.includes(key))throw Error('UNEXPECTED_NATIVE_SESSION_PACKAGE_FILE');result.push(key);}
  else throw Error('UNSAFE_NATIVE_SESSION_PACKAGE');
 }return result.sort();
}
export class NativeSessionStore{
 constructor(root,{index=bundledIndex(),platform=platformHere()}={}){
  if(typeof root!=='string'||!path.isAbsolute(root))throw Error('INVALID_NATIVE_SESSION_ROOT');
  this.root=path.resolve(root);this.store=path.join(this.root,'data','native-sessions');this.index=validateNativeSessionIndex(index);this.platform=platform;
  dirCheck(this.root);safeExistingAncestor(this.store);
 }
 assertPlatform(){if(this.platform!==this.index.platform||platformHere()!=='linux-x64')throw Error('NATIVE_SESSION_INCOMPATIBLE_PLATFORM');}
 entry(id){const p=this.index.companions.find(p=>p.id===id);if(!p)throw Error('UNKNOWN_NATIVE_SESSION_DLC');return p;}
 fileEntry(id){return this.entry(id).files.find(f=>f.path===exeFor(id));}
 target(id){this.entry(id);return path.join(this.store,path.basename(exeFor(id)));}
 checkStore(){safeExistingAncestor(this.store);if(fs.existsSync(this.store)){dirCheck(this.store);if((fs.statSync(this.store).mode&0o077)!==0)throw Error('NATIVE_SESSION_DIRECTORY_PERMISSIONS');}}
 checkPackage(id,packageDir){
  this.assertPlatform();const p=this.entry(id);if(typeof packageDir!=='string')throw Error('INVALID_NATIVE_SESSION_PACKAGE');
  const dir=path.resolve(packageDir);if(JSON.stringify(inventory(dir,pkgFiles(id)))!==JSON.stringify(pkgFiles(id)))throw Error('MISSING_NATIVE_SESSION_PACKAGE_FILE');
  let binary;for(const f of p.files){const bytes=readExact(path.join(dir,f.path),f);if(f.path===p.entrypoint)binary=bytes;}
  elf(binary);return binary;
 }
 install(id,packageDir){
  const binary=this.checkPackage(id,packageDir);this.checkStore();fs.mkdirSync(path.dirname(this.store),{recursive:true,mode:0o700});
  try{fs.mkdirSync(this.store,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}this.checkStore();
  const dest=this.target(id);if(fs.existsSync(dest)){this.verifyInstalled(id);return {id,status:'already_installed',version:this.entry(id).version};}
  const tmp=path.join(this.store,'.stage-'+randomUUID());
  try{fs.writeFileSync(tmp,binary,{flag:'wx',mode:0o500});fs.linkSync(tmp,dest);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  this.verifyInstalled(id);return {id,status:'installed_disabled',version:this.entry(id).version};
 }
 verifyInstalled(id){this.assertPlatform();this.checkStore();const file=this.target(id);const buf=readExact(file,this.fileEntry(id),{privateMode:true});elf(buf);return file;}
 verifyBuiltin(){this.assertPlatform();const entry=this.index.codex_builtin,file=path.join(this.root,entry.entrypoint);const buf=readExact(file,entry);elf(buf);fs.accessSync(file,fs.constants.X_OK);return file;}
 uninstall(id){
  this.entry(id);this.checkStore();const dest=this.target(id);
  try{const st=fs.lstatSync(dest);if(st.isSymbolicLink()||!st.isFile()||st.nlink!==1||fs.realpathSync(dest)!==dest)throw Error('UNSAFE_NATIVE_SESSION_FILE');fs.unlinkSync(dest);return true;}
  catch(e){if(e.code==='ENOENT')return false;throw e;}
 }
 status(id){
  const p=this.entry(id);if(this.platform!==this.index.platform||platformHere()!=='linux-x64')return {id,state:'incompatible_platform',version:p.version};
  try{this.verifyInstalled(id);return {id,state:'installed_disabled',version:p.version};}catch(e){return {id,state:e.code==='ENOENT'?'not_installed':'corrupt_or_unsafe',version:p.version};}
 }
 list(){return this.index.companions.map(p=>this.status(p.id));}
}
