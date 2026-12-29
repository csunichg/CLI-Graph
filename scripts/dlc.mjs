import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DeclarativeModuleStore} from '../modules/module-store.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const [cmd,id,file,...extra]=process.argv.slice(2);
try{
 if(extra.length)throw Error('INVALID_ARGUMENT');
 const store=new DeclarativeModuleStore(path.join(root,'data','modules'));
 if(['list-sessions','install-session','uninstall-session'].includes(cmd)){
  const {NativeSessionStore}=await import('../modules/native-session-store.mjs').catch(()=>{throw Error('NATIVE_SESSION_CORE_NOT_PACKAGED');});
  const native=new NativeSessionStore(root);
  if(cmd==='list-sessions'&&!id&&!file)console.log(JSON.stringify(native.list(),null,2));
  else if(cmd==='install-session'&&id&&file)console.log(JSON.stringify(native.install(id,file),null,2));
  else if(cmd==='uninstall-session'&&id&&!file)console.log(JSON.stringify({id,removed:native.uninstall(id)}));
  else throw Error('USAGE: node scripts/dlc.mjs list-sessions | install-session <dsh|kimi-code|minimax-code> <extracted-package-directory> | uninstall-session <dsh|kimi-code|minimax-code>');
 }
 else if(cmd==='list'&&!id)console.log(JSON.stringify(store.list(),null,2));
 else if(cmd==='install'&&id&&file){const info=fs.lstatSync(file);if(info.isSymbolicLink()||!info.isFile()||info.size>65536)throw Error('INVALID_DLC_FILE');console.log(JSON.stringify(store.install(id,fs.readFileSync(file)),null,2));}
 else if(cmd==='uninstall'&&id&&!file)console.log(JSON.stringify({id,removed:store.uninstall(id)}));
 else throw Error('USAGE: node scripts/dlc.mjs list | install <id> <downloaded.dlc.json> | uninstall <id>');
}catch(e){console.error(String(e.message).startsWith('USAGE:')?e.message:'DLC 操作失败：'+(e.code||e.message));process.exitCode=1;}

