import {menuStatus} from '../collector/macos/status.mjs';
import {spawn} from 'node:child_process';
import {startGraphServer} from './local-http.mjs';
import {macWorkbench} from '../collector/macos/workbench.mjs';

async function main(){
  const args=process.argv.slice(2);
  if(args.some(x=>x!=='--open'&&x!=='--menu-bar')) throw Error('UNKNOWN_ARGUMENT');
  const {provider,consumerSetup,consumerMonitorMode}=macWorkbench();
  const app=await startGraphServer(provider,{port:0,consumerSetup,consumerMonitorMode});
  console.log('GRAPH_READY '+app.url);
  if(args.includes('--open')){
    const child=spawn('/usr/bin/open',[app.url],{stdio:'ignore'});
    child.on('error',()=>console.error('OPEN_BROWSER_MANUALLY'));
    child.unref();
  }
  const stop=()=>{process.stdin.pause();app.stop().catch(()=>{process.exitCode=1;});};
  if(args.includes('--menu-bar')){
    // Keep Dock status current even while WebKit suspends the hidden window.
    let previous='',pressure='';
    const publish=()=>{
      const snapshot=provider.snapshot();
      const line=menuStatus(snapshot);
      const level=snapshot.mac_resources?.level??'unknown';
      if(level!==pressure){console.log('GRAPH_RESOURCE '+level);pressure=level;}
      if(previous!==line){console.log(line);previous=line;}
    };
    publish();
    setInterval(publish,2000).unref();
    process.stdin.once('end',stop);
    process.stdin.once('error',stop);
    process.stdin.resume();
  }
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
}
main().catch(e=>{console.error('GRAPH_START_FAILED '+(e.code||e.message));process.exitCode=1;});
