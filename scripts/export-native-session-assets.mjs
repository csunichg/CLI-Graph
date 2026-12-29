// Export only the core's exact native companion inventory. No downloads,
// uploads, CLI execution, or arbitrary archive extraction.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
import {validateNativeSessionIndex} from '../modules/native-session-store.mjs';
import {validateWindowsSessionIndex} from '../modules/windows-session-store.mjs';
import {validateRemoteRelease} from '../modules/remote-process-dlc.mjs';
import {encodeNativeSession,nativeAssetName} from '../modules/native-session-envelope.mjs';
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const sha=b=>createHash('sha256').update(b).digest('hex');
function dir(p){const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!same(fs.realpathSync(p),p))throw Error('INVALID_SESSION_EXPORT_DIRECTORY');}
function read(p,max=4*1024*1024){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>max||!same(fs.realpathSync(p),p))throw Error('INVALID_SESSION_EXPORT_FILE');return fs.readFileSync(p);}
function checkInventory(root,expected,rel=''){
 const p=path.join(root,rel);dir(p);const actual=[];
 for(const f of fs.readdirSync(p,{withFileTypes:true})){
  const key=rel?rel+'/'+f.name:f.name;
  if(f.isSymbolicLink())throw Error('INVALID_SESSION_EXPORT_INVENTORY');
  if(f.isDirectory()){if(!expected.some(n=>n.startsWith(key+'/')))throw Error('INVALID_SESSION_EXPORT_INVENTORY');actual.push(...checkInventory(root,expected,key));}
  else if(f.isFile()&&expected.includes(key))actual.push(key);
  else throw Error('INVALID_SESSION_EXPORT_INVENTORY');
 }return actual.sort();
}
export function exportNativeSessionAssets(core,output,platform){
 if(!['linux-x64','win32-x64'].includes(platform))throw Error('INVALID_SESSION_EXPORT_PLATFORM');core=path.resolve(core);output=path.resolve(output);dir(core);dir(path.join(core,'modules'));dir(path.dirname(output));
 const tag=validateRemoteRelease(JSON.parse(read(path.join(core,'modules','remote-process-release-v1.json'),1024).toString('utf8')));if(!tag)throw Error('REMOTE_DLC_RELEASE_NOT_PINNED');
 const indexName=platform==='linux-x64'?'native-session-index-v1.json':'windows-session-index-v1.json',validate=platform==='linux-x64'?validateNativeSessionIndex:validateWindowsSessionIndex;
 const index=validate(JSON.parse(read(path.join(core,'modules',indexName),65536).toString('utf8')));
 const assets=index.companions.map(e=>{
  const source=path.join(path.dirname(core),e.id+'-session'),expected=e.files.map(f=>f.path).sort();if(JSON.stringify(checkInventory(source,expected))!==JSON.stringify(expected))throw Error('INVALID_SESSION_EXPORT_INVENTORY');
  const bytes=encodeNativeSession(e,platform,p=>read(path.join(source,p)));return {name:nativeAssetName(e,platform),sha256:sha(bytes),bytes};
 });
 fs.mkdirSync(output,{mode:0o700});const created=[];
 try{for(const a of assets){const f=path.join(output,a.name);fs.writeFileSync(f,a.bytes,{flag:'wx',mode:0o600});created.push(f);}
  const manifest=path.join(output,'SESSION-DLC-SHA256SUMS-'+platform+'.txt');fs.writeFileSync(manifest,assets.map(a=>a.sha256+'  '+a.name).join('\n')+'\n',{flag:'wx',mode:0o600});created.push(manifest);
 }catch(e){for(const f of created)fs.unlinkSync(f);try{fs.rmdirSync(output);}catch{}throw e;}
 return {release_tag:tag,platform,assets:assets.map(a=>({name:a.name,sha256:a.sha256,size:a.bytes.length})),published:false};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [core,out,platform,...rest]=process.argv.slice(2);if(!core||!out||!platform||rest.length)throw Error('USAGE: node scripts/export-native-session-assets.mjs <candidate-core> <new-output-dir> <linux-x64|win32-x64>');console.log(JSON.stringify(exportNativeSessionAssets(core,out,platform),null,2));}catch(e){console.error(String(e?.message||'ASSET_EXPORT_FAILED').startsWith('USAGE:')?e.message:'SESSION_DLC_EXPORT_FAILED');process.exitCode=1;}
}
