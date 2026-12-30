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
  const resources=provider.snapshot().mac_resources;
  assert.ok(resources.ram>0);
  assert.ok(resources.targets>=1);
  assert.ok(resources.prompt.length>0);
  provider.pause();
  assert.equal(provider.snapshot().mac_resources,null);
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

// Exercise the same status channel as the AppKit host without user sessions.
if(!process.argv.includes('--probe-only')){
  const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'graph-status-'));
  const date=new Date(),dir=path.join(home,'sessions',String(date.getFullYear()),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0'));
  fs.mkdirSync(dir,{recursive:true});
  for(const id of ['one','two']){
    const records=[
      {type:'session_meta',payload:{id,cwd:'/fixture'}},
      {timestamp:date.toISOString(),type:'event_msg',payload:{type:'patch_apply_end',call_id:id,success:true,changes:{'synthetic.swift':{type:'update'}}}}
    ];
    fs.writeFileSync(path.join(dir,'rollout-'+id+'.jsonl'),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
  }
  const server=spawn(process.execPath,['graph/macos-core-server.mjs','--menu-bar'],{
    env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:home},stdio:['pipe','pipe','ignore']
  });
  let output='';
  server.stdout.on('data',chunk=>{output+=chunk;});
  async function waitLine(pattern){
    for(let i=0;i<120;i++){
      const match=output.match(pattern);
      if(match)return match[1];
      await delay(100);
    }
    assert.fail('Missing expected macOS status');
  }
  try{
    const url=new URL(await waitLine(/^GRAPH_READY (http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64})\n/));
    const headers={'x-graph-token':url.hash.slice(1),origin:url.origin,'content-type':'application/json'};
    async function mode(options){
      const res=await fetch(url.origin+'/api/monitor/mode',{method:'POST',headers,body:JSON.stringify(options)});
      assert.equal(res.status,200);
    }
    await mode({mode:'detailed',session_modules:['codex'],consent:'local_session_metadata_v1'});
    await waitLine(/GRAPH_STATUS detailed(?:-partial|-offline)? \d+ 0 2 1\n/);
    await waitLine(/GRAPH_RESOURCE (?:normal|partial|high|critical)\n/);
    const data=await (await fetch(url.origin+'/api/graph',{headers})).json();
    assert.ok(data.mac_resources.ram>0);
    assert.equal(data.mac_efficiency.overlap.count,1);
    assert.doesNotMatch(JSON.stringify(data.mac_efficiency),/fixture|synthetic\.swift/);
    output='';
    await mode({mode:'basic'});
    await waitLine(/GRAPH_STATUS basic(?:-partial|-offline)? \d+ 0 0 0\n/);
    console.log('macOS menu conflict and consent reset passed');
  }finally{
    server.stdin.end();
    if(server.exitCode===null)server.kill();
    fs.rmSync(home,{recursive:true,force:true});
  }
}
