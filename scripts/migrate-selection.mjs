// Optional portable upgrade helper: only the old package's strict tool-ID
// selection is imported. No executable, history, credential, session consent,
// project salt, alias, raw log or third-party adapter is copied.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ConsumerPreferences} from '../modules/consumer-preferences.mjs';
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const inside=(a,b)=>{const rel=path.relative(a,b);return !rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));};
const fileOk=p=>{try{const st=fs.lstatSync(p);return st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&same(fs.realpathSync(p),p);}catch{return false;}};
function rootOk(raw){
 if(typeof raw!=='string'||!path.isAbsolute(raw)||raw.includes('\0'))throw Error('ABSOLUTE_PACKAGE_ROOT_REQUIRED');
 const root=path.resolve(raw),st=fs.lstatSync(root);
 if(!st.isDirectory()||st.isSymbolicLink()||!same(fs.realpathSync(root),root))throw Error('UNSAFE_PACKAGE_ROOT');
 if(!['graph/core-server.mjs','graph/windows-core-server.mjs','graph/macos-core-server.mjs'].some(rel=>fileOk(path.join(root,rel)))||
  !fileOk(path.join(root,'modules','consumer-preferences.mjs'))||!fileOk(path.join(root,'ui','index.html')))throw Error('PACKAGE_ROOT_NOT_RECOGNIZED');
 return root;
}
export function migrateSelection({from,to,apply=false}={}){
 if(typeof apply!=='boolean')throw Error('INVALID_MIGRATION_MODE');
 const oldRoot=rootOk(from),newRoot=rootOk(to);
 if(same(oldRoot,newRoot)||inside(oldRoot,newRoot)||inside(newRoot,oldRoot))throw Error('DISTINCT_PACKAGE_ROOTS_REQUIRED');
 const oldPrefs=new ConsumerPreferences(oldRoot),newPrefs=new ConsumerPreferences(newRoot);
 const selected=oldPrefs.read(),existing=newPrefs.read();
 if(existing!==null)return {state:'destination_selection_exists',selected:[],monitoring:'paused_on_relaunch',changed:false};
 if(selected===null)return {state:'no_previous_selection',selected:[],monitoring:'paused_on_relaunch',changed:false};
 if(!apply)return {state:'ready_to_import',selected,monitoring:'paused_on_relaunch',changed:false};
 newPrefs.save(selected,{onlyIfAbsent:true});
 return {state:'imported_selection_only',selected,monitoring:'paused_on_relaunch',changed:true};
}
if(process.argv[1]&&same(path.resolve(process.argv[1]),fileURLToPath(import.meta.url))){
 const args=process.argv.slice(2);let from,to,apply=false;const seen=new Set();
 try{
  for(let i=0;i<args.length;i++){
   const a=args[i];if(seen.has(a))throw Error('INVALID_ARGUMENT');seen.add(a);
   if(a==='--from')from=args[++i];else if(a==='--to')to=args[++i];else if(a==='--apply')apply=true;else throw Error('INVALID_ARGUMENT');
  }
  console.log(JSON.stringify(migrateSelection({from,to,apply})));
 }catch(e){
  const code=String(e?.message??'');console.error('MIGRATION_FAILED '+(/^[A-Z][A-Z0-9_]{1,95}$/.test(code)?code:'LOCAL_PATH_OR_DATA_UNSAFE'));process.exitCode=1;
 }
}
