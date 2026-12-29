import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {MacProcessLive} from '../collector/modular-macos.mjs';
import {PausableProvider} from '../collector/pausable-provider.mjs';
import {startGraphServer} from '../graph/local-http.mjs';

const provider=new PausableProvider(()=>new MacProcessLive());
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'graph-mac-'));
const exe=path.join(dir,'codex');
let child;
async function waitFor(status){
  for(let i=0;i<80;i++){
    const s=provider.snapshot();
    assert.equal(s.diagnostics.process.errors,0);
    assert.equal(s.session_feed.health,'disabled');
    assert.ok(!JSON.stringify(s).includes(dir));
    const node=s.process_streams.flatMap(x=>x.nodes).find(n=>n.process.pid===child.pid);
    if(node?.status===status){
      assert.equal(node.harness,'codex');
      return node;
    }
    await delay(100);
  }
  assert.fail('Missing fixture state '+status);
}
try{
  fs.copyFileSync('/bin/sleep',exe);
  child=spawn(exe,['30'],{env:{},stdio:'ignore'});
  await once(child,'spawn');
  provider.start();
  await waitFor('observed');
  provider.pause();
  assert.equal(provider.snapshot().monitor_control.paused,true);
  provider.resume();
  await waitFor('observed');
  const done=once(child,'exit');
  child.kill();
  await done;
  assert.equal((await waitFor('exited')).exit_reason,'native_listing_absence');
  console.log('macOS process discovery, pause/resume and exit passed');
}finally{
  provider.stop();
  child?.kill();
  fs.rmSync(dir,{recursive:true,force:true});
}
if(!process.argv.includes('--probe-only')){
  const app=await startGraphServer(provider,{port:0});
  try{
    const url=app.origin+'/api/graph';
    assert.equal((await fetch(url)).status,401);
    const res=await fetch(url,{headers:{'x-graph-token':app.token}});
    assert.equal(res.status,200);
    assert.equal((await res.json()).mode,'live_macos');
    assert.equal((await fetch(app.origin+'/')).status,200);
    console.log('macOS loopback smoke passed');
  }finally{await app.stop();}
}
