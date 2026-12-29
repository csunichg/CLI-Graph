import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export class Feed {
  constructor({exe,dll,args,env,onMessage,onLost,startupTimeoutMs=15000,beforeLaunch=null}){if(!Number.isInteger(startupTimeoutMs)||startupTimeoutMs<15000||startupTimeoutMs>120000)throw Error('INVALID_STARTUP_TIMEOUT');if(beforeLaunch!==null&&typeof beforeLaunch!=='function')throw Error('INVALID_LAUNCH_VALIDATOR');Object.assign(this,{exe,dll,args,env,onMessage,onLost,startupTimeoutMs,beforeLaunch});this.running=false;this.child=null;this.timer=null;this.watchdog=null;this.received=0;this.errors=0;this.restarts=0;this.failures=0;this.last=0;}
  start(){if(this.running)return;this.running=true;this.launch();}
  launch(){
    if(!this.running)return;
    // Release native companions are revalidated on every spawn, including
    // automatic reconnect. An invalid binary is never executed.
    if(this.beforeLaunch)try{this.beforeLaunch();}catch{this.errors++;this.running=false;this.onLost();return;}
    let child;
    try{child=spawn(this.exe,this.dll?[this.dll,...this.args]:this.args,{cwd:root,env:this.env,windowsHide:true,stdio:['ignore','pipe','pipe']});}
    catch{this.failed(null);return;}
    this.child=child;let ended=false;let last=Date.now();let first=false;
    const done=()=>{if(ended)return;ended=true;clearInterval(this.watchdog);this.watchdog=null;reader.close();if(this.child===child)this.child=null;if(this.running)this.failed(child);};
    const reader=readline.createInterface({input:child.stdout,crlfDelay:Infinity});
    reader.on('line',line=>{if(!this.running||ended)return;try{
      if(line.length>2*1024*1024)throw new Error('OVERSIZE_LINE');
      const raw=JSON.parse(line.replace(/^\uFEFF/,''));this.onMessage(raw);first=true;this.received++;this.failures=0;this.last=Date.now();last=this.last;
    }catch{this.errors++;this.onLost();if(!child.killed)child.kill();}});
    child.stderr.on('data',()=>{}); // never expose or persist raw diagnostics
    child.once('error',()=>{this.errors++;done();});child.once('close',done);
    this.watchdog=setInterval(()=>{if(Date.now()-last>(first?15000:this.startupTimeoutMs)&&!child.killed){this.errors++;this.onLost();child.kill();}},2000);
    this.watchdog.unref();
  }
  failed(){this.onLost();this.restarts++;this.failures++;if(this.running){const retry=Math.min(30000,1200*2**Math.min(5,this.failures-1));this.timer=setTimeout(()=>this.launch(),retry);this.timer.unref();}}
  stop(){this.running=false;clearTimeout(this.timer);clearInterval(this.watchdog);this.timer=null;this.watchdog=null;const child=this.child;this.child=null;if(child&&!child.killed)child.kill();this.onLost();}
  diagnostics(){return {received:this.received,errors:this.errors,restarts:this.restarts,last_received_ms:this.last};}
}
