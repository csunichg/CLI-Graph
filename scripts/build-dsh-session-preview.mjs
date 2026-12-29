// Private engineering artifact, local pinned preview; not a publicly released DLC. Proves
// physical separation of the Linux DSH session adapter from the process core.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.platform!=='linux'||process.arch!=='x64')throw Error('LINUX_X64_BUILD_ONLY');
const out=path.join(root,'dist','dsh-linux-x64-session-preview');
const src=path.join(root,'build','dsh-linux-session-adapter'),exe='bin/dsh-linux-session-adapter';
const st=fs.lstatSync(src);if(!st.isFile()||st.isSymbolicLink()||st.size>4*1024*1024)throw Error('UNSAFE_DSH_ADAPTER');
const permitted=new Set([exe,'libraries/AgentSpeed-MIT.txt','THIRD_PARTY_NOTICES.md','manifest.json','README.txt','SHA256SUMS.txt']);
function verifyOutput(dir,rel=''){
 if(!fs.existsSync(dir))return;
 const st=fs.lstatSync(dir);if(st.isSymbolicLink()||!st.isDirectory())throw Error('UNSAFE_DSH_PREVIEW_OUTPUT');
 for(const item of fs.readdirSync(dir,{withFileTypes:true})){
  const key=rel?rel+'/'+item.name:item.name;
  if(item.isSymbolicLink())throw Error('UNSAFE_DSH_PREVIEW_OUTPUT');
  if(item.isDirectory()){if(![...permitted].some(p=>p.startsWith(key+'/')))throw Error('UNEXPECTED_DSH_PREVIEW_CONTENT');verifyOutput(path.join(dir,item.name),key);}
  else if(!item.isFile()||!permitted.has(key))throw Error('UNEXPECTED_DSH_PREVIEW_CONTENT');
 }
}
verifyOutput(out);
fs.mkdirSync(path.join(out,'bin'),{recursive:true});fs.mkdirSync(path.join(out,'libraries'),{recursive:true});
fs.copyFileSync(src,path.join(out,exe));fs.chmodSync(path.join(out,exe),0o755);
fs.copyFileSync(path.join(root,'libraries','AgentSpeed-MIT.txt'),path.join(out,'libraries','AgentSpeed-MIT.txt'));
fs.copyFileSync(path.join(root,'THIRD_PARTY_NOTICES.md'),path.join(out,'THIRD_PARTY_NOTICES.md'));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const manifest={schema_version:1,format:'cli-graph-private-native-session-adapter-preview-v1',module_id:'dsh',display_name:'DSH standalone session adapter',version:'0.2.3-dev',platform:'linux-x64',protocol_version:1,core_compat:{major:0,min_minor:1},capabilities:['session_observation','task_lifecycle','partial_usage','explicit_response_turn'],entrypoint:exe,sha256:hash(path.join(out,exe)),bytes:st.size,dynamic_dependencies:['libcrypto.so.3','libzstd.so.1','compatible Linux x64 C/C++ runtime'],license:'MIT',installation:'local_pinned_preview_only'};
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
fs.writeFileSync(path.join(out,'README.txt'),'Private engineering proof: physically standalone DSH sessions collector for a compatible Linux x64 runtime. It links Agent Speed DshParser, generic parsing and zstd helpers, not other vendor parsers or the all-module Monitor. No model calls, account login, raw prompt output or upstream config reads. Bounded local DSH_HOME/sessions or HOME/.dsh/sessions only; no symlinks. Protocol verified on isolated public samples. This separate artifact can be installed disabled into the matching pinned Codex-only session core with the local install-session command. Explicit --sessions --session-dlc dsh opts into launching it after verification. This is a private engineering preview, not a final production DLC or public release. New project source uses MIT; public publication pending. See Agent Speed MIT notice.\n');
fs.appendFileSync(path.join(out,'README.txt'),'\nCLI Graph first-party license (third-party notices remain separate):\n'+fs.readFileSync(path.join(root,'LICENSE'),'utf8'));
const files=[exe,'libraries/AgentSpeed-MIT.txt','THIRD_PARTY_NOTICES.md','manifest.json','README.txt'];
fs.writeFileSync(path.join(out,'SHA256SUMS.txt'),files.map(f=>hash(path.join(out,f))+'  '+f).join('\n')+'\n');
console.log(JSON.stringify({files:files.length+1,bytes:st.size,sha256:manifest.sha256,platform:manifest.platform,private:true}));
