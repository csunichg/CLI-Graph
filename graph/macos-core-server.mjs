import {spawn} from 'node:child_process';
import {startGraphServer} from './local-http.mjs';
import {macWorkbench} from '../collector/macos/workbench.mjs';

async function main(){
  if(process.platform!=='darwin'||process.arch!=='arm64')throw Error('PREVIEW_MACOS_ARM64_ONLY');
  if(+process.versions.node.split('.')[0]<24)throw Error('NODE24_REQUIRED');
  const args=process.argv.slice(2);
  if(args.some(x=>x!=='--open'&&x!=='--menu-bar')) throw Error('UNKNOWN_ARGUMENT');
  const {provider,consumerSetup,consumerMonitorMode}=macWorkbench();
  let app,stopping=false;
  const stop=async()=>{if(stopping)return;stopping=true;process.stdin.pause();process.stdin.destroy();await app.stop();};
  app=await startGraphServer(provider,{port:0,consumerSetup,consumerMonitorMode,onShutdown:args.includes('--menu-bar')?stop:null});
  console.log('GRAPH_READY '+app.url);
  if(args.includes('--open')){
    const child=spawn('/usr/bin/open',[app.url],{stdio:'ignore'});
    child.on('error',()=>console.error('OPEN_BROWSER_MANUALLY'));
    child.unref();
  }
  if(args.includes('--menu-bar')){
    process.stdin.once('end',stop);
    process.stdin.once('close',stop);
    process.stdin.once('error',stop);
    process.stdin.resume();
  }
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
}
main().catch(e=>{console.error('GRAPH_START_FAILED '+(e.code||e.message));process.exitCode=1;});
