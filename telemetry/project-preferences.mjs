// Explicitly opt-in device-local workspace keys and aliases. Never read or
// persist workspace paths, session IDs, prompt text, usage or diagnostics.
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
const opaque=/^[a-f0-9]{64}$/;
const MAX=200;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const aliasOk=x=>typeof x==='string'&&x===x.trim()&&[...x].length>=1&&[...x].length<=40&&!/[\p{Cc}\p{Cf}\/\\]/u.test(x);
function directory(dir){
 const st=fs.lstatSync(dir),real=fs.realpathSync(dir),expected=path.resolve(dir);if(!st.isDirectory()||st.isSymbolicLink()||(process.platform==='win32'?real.toLowerCase()!==expected.toLowerCase():real!==expected))throw Error('UNSAFE_PROJECT_PREFERENCES');
}
function regular(file){
 const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>65536)throw Error('UNSAFE_PROJECT_PREFERENCES');
 if(process.platform!=='win32'&&(st.mode&0o077)!==0)throw Error('UNSAFE_PROJECT_PREFERENCES_PERMISSIONS');
}
function validate(doc){
 if(!exact(doc,['version','project_salt','aliases'])||doc.version!==1||typeof doc.project_salt!=='string'||!opaque.test(doc.project_salt)||!doc.aliases||typeof doc.aliases!=='object'||Array.isArray(doc.aliases)||Object.entries(doc.aliases).length>MAX)throw Error('INVALID_PROJECT_PREFERENCES');
 for(const [k,v] of Object.entries(doc.aliases))if(!opaque.test(k)||!aliasOk(v))throw Error('INVALID_PROJECT_PREFERENCES');
 return doc;
}
export class ProjectPreferences{
 #directory;#file;#doc;
 // Caller supplies the known local app data directory, not a user API path.
 // Only invoked when the user selects --remember-workspaces.
 constructor(base){
  if(!path.isAbsolute(base))throw Error('INVALID_PROJECT_PREFERENCES_ROOT');
  directory(path.dirname(base));try{fs.mkdirSync(base,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
  directory(base);this.#directory=path.join(base,'workspace-preferences');try{fs.mkdirSync(this.#directory,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
  directory(this.#directory);if(process.platform!=='win32'&&(fs.statSync(this.#directory).mode&0o077)!==0)throw Error('UNSAFE_PROJECT_PREFERENCES_PERMISSIONS');this.#file=path.join(this.#directory,'local.json');
  if(!fs.existsSync(this.#file)){
   const doc={version:1,project_salt:randomBytes(32).toString('hex'),aliases:{}};
   try{this.#writeNew(doc);}catch(e){if(e.code!=='EEXIST')throw e;}
  }
  this.#doc=this.#read();
 }
 #read(){directory(this.#directory);if(process.platform!=='win32'&&(fs.statSync(this.#directory).mode&0o077)!==0)throw Error('UNSAFE_PROJECT_PREFERENCES_PERMISSIONS');regular(this.#file);return validate(JSON.parse(fs.readFileSync(this.#file,'utf8')));}
 #writeNew(doc){
  // Write complete content to temp, then hard-link into final name atomically.
  // Never replace any existing file while initially claiming the store.
  const tmp=path.join(this.#directory,'.new-'+randomBytes(12).toString('hex'));
  try{fs.writeFileSync(tmp,JSON.stringify(doc)+'\n',{flag:'wx',mode:0o600});fs.linkSync(tmp,this.#file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
 }
 #replace(doc){
  regular(this.#file);directory(this.#directory);
  const tmp=path.join(this.#directory,'.new-'+randomBytes(12).toString('hex'));
  try{fs.writeFileSync(tmp,JSON.stringify(doc)+'\n',{flag:'wx',mode:0o600});fs.renameSync(tmp,this.#file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
 }
 get projectSalt(){return this.#doc.project_salt;}
 view(observedKeys){
  const current=this.#read();
  if(current.project_salt!==this.#doc.project_salt)throw Error('PROJECT_PREFERENCES_KEY_CHANGED_RESTART');
  return {enabled:true,identity_scope:'device_local',aliases:[...new Set(observedKeys)].filter(k=>opaque.test(k)&&Object.hasOwn(current.aliases,k)).map(k=>({project_key:k,alias:current.aliases[k]}))};
 }
 setAlias(projectKey,alias,observedKeys){
  if(typeof projectKey!=='string'||!opaque.test(projectKey)||!observedKeys.includes(projectKey)||!(alias===null||aliasOk(alias)))throw Error('INVALID_PROJECT_ALIAS');
  const lock=path.join(this.#directory,'.alias-write-lock');
  fs.writeFileSync(lock,'',{flag:'wx',mode:0o600});
  try{const current=this.#read();if(current.project_salt!==this.#doc.project_salt)throw Error('PROJECT_PREFERENCES_KEY_CHANGED_RESTART');
  if(alias===null)delete current.aliases[projectKey];
  else {if(!Object.hasOwn(current.aliases,projectKey)&&Object.keys(current.aliases).length>=MAX)throw Error('PROJECT_ALIAS_LIMIT');current.aliases[projectKey]=alias;}
  this.#replace(current);this.#doc=current;return this.view(observedKeys);
  }finally{fs.unlinkSync(lock);}
 }
}
