// Prepare separate, verified process-module release assets from a clean full
// candidate. This does not publish or amend any GitHub release or package.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {DeclarativeModuleStore} from '../modules/module-store.mjs';
import {validateRemoteRelease,processAssetName} from '../modules/remote-process-dlc.mjs';
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function dir(p){const s=fs.lstatSync(p);if(s.isSymbolicLink()||!s.isDirectory()||!same(fs.realpathSync(p),p))throw Error('UNSAFE_ASSET_DIRECTORY');}
function read(file,max=65536){const s=fs.lstatSync(file);if(s.isSymbolicLink()||!s.isFile()||s.nlink!==1||s.size>max||!same(fs.realpathSync(file),file))throw Error('UNSAFE_ASSET_INPUT');return fs.readFileSync(file);}
export function exportProcessDlcAssets(core,output,platform){
 if(!['linux-x64','win32-x64'].includes(platform))throw Error('INVALID_ASSET_PLATFORM');
 core=path.resolve(core);output=path.resolve(output);dir(core);dir(path.join(core,'modules'));dir(path.dirname(output));
 const tag=validateRemoteRelease(JSON.parse(read(path.join(core,'modules','remote-process-release-v1.json')).toString('utf8')));
 if(!tag)throw Error('REMOTE_DLC_RELEASE_NOT_PINNED');
 const index=JSON.parse(read(path.join(core,'modules',platform==='win32-x64'?'release-index-windows-v1.json':'release-index-v1.json')).toString('utf8'));
 const store=new DeclarativeModuleStore(path.join(output,'unused-validation-store'),{index,platform});
 const source=path.join(path.dirname(core),'process-dlc');dir(source);
 const assets=['dsh','kimi-code','minimax-code'].map(id=>{
  const e=store.entry(id),bytes=read(path.join(source,e.filename));store.check(bytes,id);return {name:processAssetName(e,platform),bytes,sha256:e.sha256};
 });
 // Exclusive directory creation only after every input has passed pinned verification.
 fs.mkdirSync(output,{mode:0o700});
 const created=[];try{
  for(const a of assets){const file=path.join(output,a.name);fs.writeFileSync(file,a.bytes,{flag:'wx',mode:0o600});created.push(file);}
  const manifest=path.join(output,'PROCESS-DLC-SHA256SUMS-'+platform+'.txt');fs.writeFileSync(manifest,assets.map(a=>a.sha256+'  '+a.name).join('\n')+'\n',{flag:'wx',mode:0o600});created.push(manifest);
 }catch(e){for(const file of created)fs.unlinkSync(file);try{fs.rmdirSync(output);}catch{}throw e;}
 return {release_tag:tag,platform,assets:assets.map(x=>({name:x.name,sha256:x.sha256,size:x.bytes.length})),published:false};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [core,out,platform,...extra]=process.argv.slice(2);if(!core||!out||!platform||extra.length)throw Error('USAGE: node scripts/export-process-dlc-assets.mjs <candidate-core> <new-output-dir> <linux-x64|win32-x64>');console.log(JSON.stringify(exportProcessDlcAssets(core,out,platform),null,2));}catch(e){console.error(String(e?.message||'ASSET_EXPORT_FAILED').startsWith('USAGE:')?e.message:'PROCESS_DLC_EXPORT_FAILED');process.exitCode=1;}
}
