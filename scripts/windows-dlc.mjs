import fs from 'node:fs';import path from 'node:path';import {root} from '../collector/feed.mjs';import {DeclarativeModuleStore} from '../modules/module-store.mjs';
const [cmd,id,file,...extra]=process.argv.slice(2);
try{
 if(process.platform!=='win32'||process.arch!=='x64'||extra.length)throw Error('WINDOWS_X64_ONLY');
 const store=new DeclarativeModuleStore(path.join(root,'data','modules'),{index:JSON.parse(fs.readFileSync(new URL('../modules/release-index-windows-v1.json',import.meta.url),'utf8'))});
 let result;
 if(cmd==='list'&&!id&&!file)result=store.list();
 else if(cmd==='install'&&id&&file){const st=fs.lstatSync(file);if(st.isSymbolicLink()||!st.isFile()||st.size>65536)throw Error('INVALID_DLC_FILE');result=store.install(id,fs.readFileSync(file));}
 else if(cmd==='uninstall'&&id&&!file)result={id,removed:store.uninstall(id)};
 else if(['list-sessions','install-session','uninstall-session'].includes(cmd)){
  const {WindowsSessionStore}=await import('../modules/windows-session-store.mjs');const sessions=new WindowsSessionStore(root);
  if(cmd==='list-sessions'&&!id&&!file)result=sessions.list();
  else if(cmd==='install-session'&&id&&file)result=sessions.install(id,file);
  else if(cmd==='uninstall-session'&&id&&!file)result={id,removed:sessions.uninstall(id)};
  else throw Error('INVALID_ARGUMENT');
 }else throw Error('INVALID_ARGUMENT');
 console.log(JSON.stringify(result,null,2));
}catch(e){console.error('WINDOWS_DLC_FAILED '+(e.code||e.message));process.exitCode=1;}
