// Release-builder only, on local binaries from the pinned reviewed source.
// The installer never invokes this script or trusts an incoming package's hash.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
import {validateNativeSessionIndex} from '../modules/native-session-store.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.platform!=='linux'||process.arch!=='x64')throw Error('LINUX_X64_BUILD_ONLY');
function info(file){const st=fs.lstatSync(file);if(st.isSymbolicLink()||!st.isFile()||st.nlink!==1||st.size<=0||st.size>4*1024*1024)throw Error('UNSAFE_RELEASE_INPUT');const b=fs.readFileSync(file);return {sha256:createHash('sha256').update(b).digest('hex'),size:b.length};}
const entrypoint='build/codex-linux-session-adapter';
function companion(id){
 const packageDir=path.join(root,'dist',id+'-linux-x64-session-preview'),exe='bin/'+id+'-linux-session-adapter';
 const files=[exe,'libraries/AgentSpeed-MIT.txt','THIRD_PARTY_NOTICES.md','manifest.json','README.txt','SHA256SUMS.txt'].sort().map(p=>({path:p,...info(path.join(packageDir,p))}));
 const binary=info(path.join(root,'build',id+'-linux-session-adapter')),packaged=files.find(f=>f.path===exe),manifest=JSON.parse(fs.readFileSync(path.join(packageDir,'manifest.json'),'utf8'));
 if(binary.sha256!==packaged.sha256||binary.size!==packaged.size||manifest.entrypoint!==exe||manifest.sha256!==binary.sha256||manifest.bytes!==binary.size||manifest.module_id!==id||manifest.platform!=='linux-x64')throw Error('PACKAGE_NOT_LOCAL_BUILD');
 return {id,version:manifest.version,entrypoint:exe,files};
}
const index=validateNativeSessionIndex({schema_version:1,channel:'private-native-session-preview-pinned',platform:'linux-x64',codex_builtin:{entrypoint,...info(path.join(root,entrypoint))},companions:['dsh','kimi-code','minimax-code'].map(companion)});
fs.writeFileSync(path.join(root,'modules','native-session-index-v1.json'),JSON.stringify(index,null,2)+'\n');
console.log(JSON.stringify({codex_bytes:index.codex_builtin.size,codex_sha256:index.codex_builtin.sha256,companions:index.companions.map(p=>({id:p.id,...p.files.find(f=>f.path===p.entrypoint)}))}));
