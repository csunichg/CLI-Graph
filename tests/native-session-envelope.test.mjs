import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import fs from 'node:fs';
import {encodeNativeSession,decodeNativeSession,nativeAssetName,nativeAssetSize} from '../modules/native-session-envelope.mjs';
function fixture(platform,id){
 const raw=JSON.parse(fs.readFileSync('modules/'+(platform==='linux-x64'?'native-session-index-v1.json':'windows-session-index-v1.json'),'utf8'));
 const entry=structuredClone(raw.companions.find(p=>p.id===id)),map=new Map();
 for(const f of entry.files){const b=Buffer.from('synthetic:'+f.path);map.set(f.path,b);f.sha256=createHash('sha256').update(b).digest('hex');f.size=b.length;}
 return {entry,map};
}
test('exact canonical envelope for each pinned Linux and Windows companion, asset names and lengths distinct',()=>{
 for(const plat of ['linux-x64','win32-x64'])for(const id of ['dsh','kimi-code','minimax-code']){
  const {entry,map}=fixture(plat,id),bytes=encodeNativeSession(entry,plat,p=>map.get(p));assert.equal(bytes.length,nativeAssetSize(entry,plat));assert.ok(nativeAssetName(entry,plat).endsWith(plat+'.dlc.json'));
  const decoded=decodeNativeSession(entry,plat,bytes);assert.equal(decoded.length,map.size);for(const f of decoded)assert.deepEqual(f.bytes,map.get(f.path));
 }
});
test('wrong platform, truncated, digest mismatch, extra/duplicate/path traversal all rejected before any staging',()=>{
 const plat='linux-x64',{entry,map}=fixture(plat,'dsh'),bytes=encodeNativeSession(entry,plat,p=>map.get(p));const parse=()=>JSON.parse(bytes.toString('utf8')),write=d=>Buffer.from(JSON.stringify(d)+'\n');
 assert.throws(()=>decodeNativeSession(entry,'win32-x64',bytes));assert.throws(()=>decodeNativeSession(entry,plat,bytes.subarray(0,bytes.length-1)));
 const alter=parse();const b=Buffer.from(alter.files[0].base64,'base64');b[0]^=1;alter.files[0].base64=b.toString('base64');assert.throws(()=>decodeNativeSession(entry,plat,write(alter)),/DIGEST_MISMATCH/);
 for(const mutate of [d=>d.files[0].path='../secret',d=>d.files[0]=d.files[1],d=>d.files.push(d.files[0]),d=>d.url='https://evil.test',d=>d.id='codex',d=>d.files.reverse()]){const d=parse();mutate(d);assert.throws(()=>decodeNativeSession(entry,plat,write(d)));}
 assert.throws(()=>encodeNativeSession(entry,plat,()=>Buffer.from('wrong')));const invalid=structuredClone(entry);invalid.files[0].path='../escape';assert.throws(()=>nativeAssetSize(invalid,plat));const huge=structuredClone(entry);for(const f of huge.files)f.size=4*1024*1024;assert.throws(()=>nativeAssetSize(huge,plat),/TOO_LARGE/);
});

import os from 'node:os';import path from 'node:path';
import {NativeSessionStore} from '../modules/native-session-store.mjs';
import {WindowsSessionStore} from '../modules/windows-session-store.mjs';
import {RemoteNativeSessionDlc} from '../modules/remote-native-session.mjs';
import {PausableProvider,ConsumerMonitorMode} from '../collector/pausable-provider.mjs';
import {ConsumerSetup} from '../modules/consumer-setup.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
function nativeFixture(root,platform){
 const index=JSON.parse(fs.readFileSync('modules/'+(platform==='linux-x64'?'native-session-index-v1.json':'windows-session-index-v1.json'),'utf8'));
 const entry=index.companions.find(p=>p.id==='dsh'),map=new Map();
 for(const f of entry.files){
  let b=Buffer.from('synthetic:'+f.path);
  if(f.path===entry.entrypoint&&platform==='linux-x64'){b=Buffer.alloc(128);b.set([0x7f,0x45,0x4c,0x46,2,1,1]);b.writeUInt16LE(2,16);b.writeUInt16LE(62,18);}
  if(f.path.endsWith('.dll')){b=Buffer.alloc(128);b[0]=0x4d;b[1]=0x5a;b.writeUInt32LE(64,0x3c);b.writeUInt32LE(0x4550,64);}
  map.set(f.path,b);f.sha256=createHash('sha256').update(b).digest('hex');f.size=b.length;
 }
 const store=platform==='linux-x64'?new NativeSessionStore(root,{index}):new WindowsSessionStore(root,{index});
 return {store,entry,bytes:encodeNativeSession(entry,platform,p=>map.get(p))};
}
test('remote native transport verifies and stages with actual platform store; no execution, no auto-enable, no partial install',async()=>{
 const platform=process.platform+'-'+process.arch;if(!['linux-x64','win32-x64'].includes(platform))return;
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-native-remote-'));try{
  const {store,bytes}=nativeFixture(root,platform);let calls=0;const tag='v0.5.5-preview';
  for(const fetchFn of [()=>{calls++;throw Error('offline');},()=>{calls++;return new Response(bytes.subarray(0,10));},()=>{calls++;const bad=Buffer.from(bytes);bad[50]^=1;return new Response(bad);}]){
   await assert.rejects(new RemoteNativeSessionDlc(store,{releaseTag:tag,fetchFn}).install('dsh'));assert.equal(store.status('dsh').state,'not_installed');
  }
  const remote=new RemoteNativeSessionDlc(store,{releaseTag:tag,fetchFn:async(url,opt)=>{calls++;assert.ok(url.endsWith(nativeAssetName(store.entry('dsh'),platform)));assert.equal(opt.credentials,'omit');return new Response(bytes);}});
  assert.equal(remote.plan('dsh').available,true);assert.equal((await remote.install('dsh')).status,'installed_disabled');assert.equal(store.status('dsh').state,'installed_disabled');assert.equal(calls,4);assert.equal((await remote.install('dsh')).status,'already_installed');assert.equal(calls,4);assert.equal(store.uninstall('dsh'),true);
 }finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
});
test('remote session route requires explicit authenticated POST, session consent independent, remove only inactive while paused',async()=>{
 const platform=process.platform+'-'+process.arch;if(!['linux-x64','win32-x64'].includes(platform))return;
 const outer=fs.mkdtempSync(path.join(os.tmpdir(),'graph-session-http-')),root=path.join(outer,'core');fs.mkdirSync(root);let app;
 try{
  const {store,bytes}=nativeFixture(root,platform);let calls=0;const factory=()=>({start(){throw Error('NO_MODEL_OR_SCAN');},stop(){},snapshot(){return {process_streams:[]};}});
  const provider=new PausableProvider(factory);provider.paused=true;
  const consumer=new ConsumerSetup(root,{configureScope:()=>{}});const mode=new ConsumerMonitorMode({root,provider,basicFactory:factory,sessionFactory:()=>factory(),store,started:()=>consumer.started,remoteFactory:s=>new RemoteNativeSessionDlc(s,{releaseTag:'v0.5.5-preview',fetchFn:async()=>{calls++;return new Response(bytes);}})});
  app=await startGraphServer(provider,{consumerSetup:consumer,consumerMonitorMode:mode});const url=new URL(app.url),headers={'X-Graph-Token':url.hash.slice(1),Origin:url.origin};const get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers});return r.json();};const post=(route,h=headers,body)=>fetch(url.origin+'/api/'+route,{method:'POST',headers:h,...(body?{body}:{})});
  assert.equal((await post('monitor/session-download/dsh')).status,409);assert.equal(calls,0);await post('consumer/guide/none');
  assert.equal((await post('monitor/session-download/dsh',{})).status,403);assert.equal((await post('monitor/session-download/dsh',headers,'x')).status,400);assert.equal(calls,0);
  assert.equal((await get()).monitor_mode.choices.find(c=>c.id==='dsh').remote_dlc.available,true);
  assert.equal((await post('monitor/session-download/dsh')).status,200);assert.equal(calls,1);let s=await get();assert.equal(s.monitor_mode.mode,'basic');assert.deepEqual(s.monitor_mode.session_modules,[]);assert.equal(s.monitor_control.paused,true);assert.equal(s.monitor_control.generation,0);assert.equal(s.monitor_mode.choices.find(c=>c.id==='dsh').state,'available');
  mode.selected=['dsh'];assert.equal((await post('monitor/session-remove/dsh')).status,409);mode.selected=[];assert.equal((await post('monitor/session-remove/dsh')).status,200);assert.equal(store.status('dsh').state,'not_installed');assert.equal(calls,1);
 }finally{await app?.stop();fs.rmSync(outer,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
});
import {exportNativeSessionAssets} from '../scripts/export-native-session-assets.mjs';
test('native export uses only fixed exact inventory and does not publish; unpinned/extra/corrupt input fails closed',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-native-export-'));try{
  for(const platform of ['linux-x64','win32-x64']){
   const base=path.join(root,platform),core=path.join(base,'core'),modules=path.join(core,'modules');fs.mkdirSync(modules,{recursive:true});
   const file=platform==='linux-x64'?'native-session-index-v1.json':'windows-session-index-v1.json',index=JSON.parse(fs.readFileSync('modules/'+file,'utf8'));
   for(const e of index.companions){const f=fixture(platform,e.id);e.files=f.entry.files;for(const [n,b] of f.map){const target=path.join(base,e.id+'-session',n);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,b);}}
   fs.writeFileSync(path.join(modules,file),JSON.stringify(index));const cfg=path.join(modules,'remote-process-release-v1.json'),out=path.join(root,'assets-'+platform);
   fs.writeFileSync(cfg,JSON.stringify({schema_version:1,release_tag:null}));assert.throws(()=>exportNativeSessionAssets(core,out,platform),/NOT_PINNED/);assert.equal(fs.existsSync(out),false);
   fs.writeFileSync(cfg,JSON.stringify({schema_version:1,release_tag:'v0.5.5-preview'}));const extra=path.join(base,'dsh-session','extra');fs.writeFileSync(extra,'bad');assert.throws(()=>exportNativeSessionAssets(core,out,platform));assert.equal(fs.existsSync(out),false);fs.unlinkSync(extra);
   const result=exportNativeSessionAssets(core,out,platform);assert.equal(result.published,false);assert.equal(result.assets.length,3);
   for(const a of result.assets){const e=index.companions.find(e=>nativeAssetName(e,platform)===a.name);assert.equal(decodeNativeSession(e,platform,fs.readFileSync(path.join(out,a.name))).length,e.files.length);}
  }
 }finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
});
