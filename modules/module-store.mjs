// Declarative DLCs only; no arbitrary archive extraction, executable plugin,
// shell command, lifecycle script, network download, or global installation.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {validateManifest,compatible,verifyArtifact,CATALOG} from './registry.mjs';
import {compileDiscoveryRules} from './discovery-rules.mjs';
const PINNED=JSON.parse(fs.readFileSync(new URL('./release-index-v1.json',import.meta.url),'utf8'));
const plain=o=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const exact=(o,ks)=>plain(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const known=new Set(CATALOG.filter(c=>c.kind==='dlc').map(c=>c.id));
const idPattern=/^[a-z][a-z0-9-]{0,47}$/;
function samePath(a,b){return process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;}
function safeRoot(root){let p=root;while(!fs.existsSync(p)){const up=path.dirname(p);if(up===p)throw Error('UNSAFE_MODULE_STORE');p=up;}const st=fs.lstatSync(p);if(st.isSymbolicLink()||!st.isDirectory()||!samePath(fs.realpathSync(p),p))throw Error('UNSAFE_MODULE_STORE');}
function validateIndex(index){
 if(!exact(index,['schema_version','channel','packages'])||index.schema_version!==1||index.channel!=='local-preview-pinned'||!Array.isArray(index.packages)||index.packages.length>32)throw Error('INVALID_RELEASE_INDEX');
 const ids=new Set();
 for(const p of index.packages){
  if(!exact(p,['id','version','filename','sha256','size','platforms'])||!known.has(p.id)||ids.has(p.id)||!/^\d+\.\d+\.\d+$/.test(p.version)||p.filename!==p.id+'-'+p.version+'.dlc.json'||!/^[a-f0-9]{64}$/.test(p.sha256)||!Number.isInteger(p.size)||p.size<=0||p.size>65536||!Array.isArray(p.platforms)||!p.platforms.length)throw Error('INVALID_RELEASE_ENTRY');
  ids.add(p.id);
 }
 return structuredClone(index);
}
export class DeclarativeModuleStore{
 constructor(root,{platform=process.platform+'-'+process.arch,index=PINNED,create=false}={}){
  if(typeof root!=='string'||!path.isAbsolute(root))throw Error('INVALID_MODULE_STORE');
  this.root=path.resolve(root);this.platform=platform;this.index=validateIndex(index);
  safeRoot(this.root);if(create)fs.mkdirSync(this.root,{recursive:true});
  if(fs.existsSync(this.root)){
   const st=fs.lstatSync(this.root);if(st.isSymbolicLink()||!st.isDirectory()||!samePath(fs.realpathSync(this.root),this.root))throw Error('UNSAFE_MODULE_STORE');
  }
 }
 entry(id){if(typeof id!=='string'||!idPattern.test(id)||!known.has(id))throw Error('UNKNOWN_DLC');const e=this.index.packages.find(x=>x.id===id);if(!e)throw Error('DLC_NOT_AVAILABLE');return e;}
 target(id){this.entry(id);return path.join(this.root,id+'.dlc.json');}
 check(bytes,id){
  const expected=this.entry(id);
  if(!Buffer.isBuffer(bytes)||bytes.length!==expected.size||!verifyArtifact(bytes,expected.sha256))throw Error('DLC_DIGEST_MISMATCH');
  let pkg;try{pkg=JSON.parse(bytes.toString('utf8'));}catch{throw Error('INVALID_DLC_PACKAGE');}
  if(!exact(pkg,['schema_version','format','manifest','discovery'])||pkg.schema_version!==1||pkg.format!=='cli-graph-declarative-dlc-v1')throw Error('INVALID_DLC_PACKAGE');
  const manifest=validateManifest(pkg.manifest);
  if(manifest.id!==id||manifest.version!==expected.version||manifest.entrypoint!=='bin/discovery-v1.json'||manifest.capabilities.length!==1||manifest.capabilities[0]!=='process_discovery'||JSON.stringify(manifest.platforms)!==JSON.stringify(expected.platforms))throw Error('DLC_MANIFEST_MISMATCH');
  if(!compatible(manifest,this.platform))throw Error('DLC_PLATFORM_INCOMPATIBLE');
  compileDiscoveryRules(id,pkg.discovery);
  return {manifest,discovery:structuredClone(pkg.discovery)};
 }
 read(id){safeRoot(this.root);const file=this.target(id);if(!fs.existsSync(file))throw Error('DLC_NOT_INSTALLED');const st=fs.lstatSync(file);if(st.isSymbolicLink()||!st.isFile()||st.size>65536||!samePath(fs.realpathSync(file),file))throw Error('UNSAFE_INSTALLED_DLC');return this.check(fs.readFileSync(file),id);}
 install(id,bytes){
  const pkg=this.check(bytes,id); // authenticate against pinned digest before writing
  safeRoot(this.root);fs.mkdirSync(this.root,{recursive:true});
  const st=fs.lstatSync(this.root);if(st.isSymbolicLink()||!st.isDirectory()||!samePath(fs.realpathSync(this.root),this.root))throw Error('UNSAFE_MODULE_STORE');
  const target=this.target(id);
  if(fs.existsSync(target)){this.read(id);return {id,status:'already_installed',version:pkg.manifest.version};}
  const tmp=path.join(this.root,'.stage-'+randomUUID());
  try{fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});fs.linkSync(tmp,target);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  this.read(id);return {id,status:'installed_disabled',version:pkg.manifest.version};
 }
 uninstall(id){
  safeRoot(this.root);const target=this.target(id);if(!fs.existsSync(target))return false;
  const st=fs.lstatSync(target);if(st.isSymbolicLink()||!st.isFile()||!samePath(fs.realpathSync(target),target))throw Error('UNSAFE_INSTALLED_DLC');
  // Only the single explicitly named module data file; never recursive delete.
  fs.unlinkSync(target);return true;
 }
 status(id){
  const e=this.entry(id);if(!e.platforms.includes(this.platform))return {id,state:'incompatible_platform',version:e.version};
  if(!fs.existsSync(this.target(id)))return {id,state:'not_installed',version:e.version};
  try{const p=this.read(id);return {id,state:'installed_disabled',version:p.manifest.version};}catch{return {id,state:'corrupt_or_unsafe',version:e.version};}
 }
 list(){return this.index.packages.map(p=>({...this.status(p.id),filename:p.filename,sha256:p.sha256,size:p.size}));}
}

