import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {DeclarativeModuleStore} from '../modules/module-store.mjs';
import {RemoteProcessDlc,processAssetName,validateRemoteRelease} from '../modules/remote-process-dlc.mjs';
const tag='v0.5.5-preview',origin='https://github.com/csunichg/CLI-Graph/releases/download/'+tag+'/CLI-Graph-Process-dsh-0.1.0-linux-x64.dlc.json';
const fixture=()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-remote-')),dir=path.join(root,'modules'),store=new DeclarativeModuleStore(dir,{platform:'linux-x64'});const bytes=fs.readFileSync('dist/dlc/dsh-0.1.0.dlc.json');return {root,dir,store,bytes,drop:()=>fs.rmSync(root,{recursive:true,force:true})};};
test('release is build-pinned; absent tag never contacts network',async()=>{const f=fixture();try{
 let calls=0;const remote=new RemoteProcessDlc(f.store,{releaseTag:null,fetchFn:()=>{calls++;throw Error('NETWORK');}});assert.equal(remote.plan('dsh').available,false);await assert.rejects(remote.install('dsh'),/REMOTE_DLC_UNAVAILABLE/);assert.equal(calls,0);assert.equal(fs.existsSync(f.dir),false);
 for(const v of ['latest','v1.2.3/../../x','https://bad.test','v1.2.3?x=y'])assert.throws(()=>validateRemoteRelease({schema_version:1,release_tag:v}));
 assert.notEqual(processAssetName(f.store.entry('dsh'),'linux-x64'),processAssetName({...f.store.entry('dsh'),platforms:['win32-x64']},'win32-x64'));
 }finally{f.drop();}});
test('official URL and exact descriptor; installed disabled; no repeated download',async()=>{const f=fixture();try{
 const calls=[];const remote=new RemoteProcessDlc(f.store,{releaseTag:tag,fetchFn:async(url,opt)=>{calls.push(url);assert.equal(opt.redirect,'manual');assert.equal(opt.credentials,'omit');assert.ok(opt.signal);return new Response(f.bytes,{headers:{'content-length':String(f.bytes.length)}});}});
 assert.equal(remote.plan('dsh').available,true);assert.deepEqual(calls,[]);assert.equal((await remote.install('dsh')).status,'installed_disabled');assert.deepEqual(calls,[origin]);assert.equal(f.store.status('dsh').state,'installed_disabled');assert.equal((await remote.install('dsh')).status,'already_installed');assert.deepEqual(calls,[origin]);assert.equal(f.store.uninstall('dsh'),true);
 }finally{f.drop();}});
test('single legitimate release CDN redirect; reject lookalikes, credentials, second hops',async()=>{const f=fixture();try{
 const good='https://release-assets.githubusercontent.com/github-production-release-asset/1/file?sig=fake';
 for(const location of ['https://evil.test/a','https://release-assets.githubusercontent.com.evil.test/github-production-release-asset/x','https://user:pass@release-assets.githubusercontent.com/github-production-release-asset/x','http://release-assets.githubusercontent.com/github-production-release-asset/x','https://release-assets.githubusercontent.com:444/github-production-release-asset/x','https://release-assets.githubusercontent.com/arbitrary/x']){
  let n=0;const remote=new RemoteProcessDlc(f.store,{releaseTag:tag,fetchFn:async()=>{n++;return new Response(null,{status:302,headers:{location}});}});await assert.rejects(remote.install('dsh'),/REMOTE_DLC_REDIRECT_REJECTED/);assert.equal(n,1);assert.equal(fs.existsSync(f.dir),false);
 }
 let n=0;const loop=new RemoteProcessDlc(f.store,{releaseTag:tag,fetchFn:async()=>{n++;return new Response(null,{status:302,headers:{location:good}});}});await assert.rejects(loop.install('dsh'),/REMOTE_DLC_REDIRECT_REJECTED/);assert.equal(n,2);
 const calls=[];const remote=new RemoteProcessDlc(f.store,{releaseTag:tag,fetchFn:async url=>{calls.push(url);return url===origin?new Response(null,{status:302,headers:{location:good}}):new Response(f.bytes);}});
 assert.equal((await remote.install('dsh')).status,'installed_disabled');assert.deepEqual(calls,[origin,good]);
 }finally{f.drop();}});
test('truncated, oversized, altered, unavailable, offline downloads leave no staged data',async()=>{const f=fixture();try{
 const bad=Buffer.from(f.bytes);bad[0]^=1;
 const cases=[()=>new Response(f.bytes.subarray(0,50)),()=>new Response(Buffer.concat([f.bytes,Buffer.from('x')])),()=>new Response(bad),()=>new Response(f.bytes,{headers:{'content-length':'1'}}),()=>new Response('fake secret',{status:404}),()=>{throw Error('signed temporary link fake secret');}];
 for(const fetchFn of cases){const remote=new RemoteProcessDlc(f.store,{releaseTag:tag,fetchFn});await assert.rejects(remote.install('dsh'),e=>['DLC_DIGEST_MISMATCH','REMOTE_DLC_DOWNLOAD_UNAVAILABLE'].includes(e.message));assert.equal(fs.existsSync(f.dir),false);}
 f.store.install('dsh',f.bytes);fs.writeFileSync(f.store.target('dsh'),'corrupt');let calls=0;const remote=new RemoteProcessDlc(f.store,{releaseTag:tag,fetchFn:()=>{calls++;}});await assert.rejects(remote.install('dsh'),/REMOTE_DLC_UNAVAILABLE/);assert.equal(calls,0);assert.equal(fs.readFileSync(f.store.target('dsh'),'utf8'),'corrupt');
 }finally{f.drop();}});

import {exportProcessDlcAssets} from '../scripts/export-process-dlc-assets.mjs';
import {ConsumerSetup} from '../modules/consumer-setup.mjs';
import {readOnlyCliCatalog} from '../modules/cli-help.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
import {PausableProvider} from '../collector/pausable-provider.mjs';
test('asset export verifies every pinned descriptor, distinct platforms, no output for unpinned or corrupt input',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-dlc-assets-'));try{
  const core=path.join(root,'core'),mod=path.join(core,'modules'),source=path.join(root,'process-dlc');fs.mkdirSync(mod,{recursive:true});fs.mkdirSync(source);
  const config=path.join(mod,'remote-process-release-v1.json');fs.writeFileSync(config,JSON.stringify({schema_version:1,release_tag:null}));
  for(const plat of ['linux-x64','win32-x64']){
   const indexName=plat==='win32-x64'?'release-index-windows-v1.json':'release-index-v1.json';fs.copyFileSync('modules/'+indexName,path.join(mod,indexName));
   const store=new DeclarativeModuleStore(path.join(root,'unused'),{index:JSON.parse(fs.readFileSync(path.join(mod,indexName),'utf8')),platform:plat});
   for(const e of store.index.packages){const b=fs.readFileSync('dist/dlc/'+e.filename,'utf8');fs.writeFileSync(path.join(source,e.filename),plat==='win32-x64'?b.replace('linux-x64','win32-x64'):b);}
   const out=path.join(root,plat);fs.writeFileSync(config,JSON.stringify({schema_version:1,release_tag:null}));assert.throws(()=>exportProcessDlcAssets(core,out,plat),/NOT_PINNED/);assert.equal(fs.existsSync(out),false);
   fs.writeFileSync(config,JSON.stringify({schema_version:1,release_tag:tag}));const src=path.join(source,store.entry('dsh').filename),b=fs.readFileSync(src);fs.writeFileSync(src,'bad');assert.throws(()=>exportProcessDlcAssets(core,out,plat));assert.equal(fs.existsSync(out),false);fs.writeFileSync(src,b);
   const result=exportProcessDlcAssets(core,out,plat);assert.equal(result.published,false);assert.equal(result.assets.length,3);assert.ok(result.assets.every(a=>a.name.endsWith(plat+'.dlc.json')));assert.equal(fs.readdirSync(out).length,4);assert.throws(()=>exportProcessDlcAssets(core,out,plat));
  }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('consumer download needs authenticated explicit POST, install stays disabled, remove only paused and unselected',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-dlc-consumer-'));let app;try{
  const data=fs.readFileSync('dist/dlc/dsh-0.1.0.dlc.json','utf8'),bytes=Buffer.from(process.platform==='win32'?data.replace('linux-x64','win32-x64'):data);let calls=0,enabled=false;
  const provider=new PausableProvider(()=>({start(){throw Error('NO_SCAN');},stop(){},snapshot(){return {process_streams:[]};}}));provider.paused=true;
  const setup=new ConsumerSetup(root,{catalog:()=>readOnlyCliCatalog({pathValue:''}),configureScope:()=>{},canRemove:()=>provider.paused&&!enabled,enableModule:()=>{enabled=true;},remoteFactory:store=>new RemoteProcessDlc(store,{releaseTag:tag,fetchFn:async()=>{calls++;return new Response(bytes);}})});
  app=await startGraphServer(provider,{consumerSetup:setup});const url=new URL(app.url),headers={'X-Graph-Token':url.hash.slice(1),Origin:url.origin};const get=async()=>{const r=await fetch(url.origin+'/api/graph',{headers});return (await r.json()).consumer;};const post=(route,h=headers,body)=>fetch(url.origin+'/api/consumer/'+route,{method:'POST',headers:h,...(body?{body}:{})});
  assert.equal((await get()).entries.find(x=>x.id==='dsh').remote_dlc.available,true);assert.equal((await post('download-dlc/dsh')).status,409);assert.equal(calls,0);await post('guide/none');
  assert.equal((await post('download-dlc/dsh',{})).status,403);assert.equal((await post('download-dlc/dsh',headers,'x')).status,400);assert.equal((await post('download-dlc/unknown')).status,404);assert.equal(calls,0);
  assert.equal((await post('download-dlc/dsh')).status,200);assert.equal(calls,1);assert.equal(enabled,false);assert.equal(provider.paused,true);assert.equal((await get()).entries.find(x=>x.id==='dsh').module,'installed_disabled');
  assert.equal((await post('remove-dlc/dsh')).status,200);assert.ok((await get()).entries.find(x=>x.id==='dsh').remote_dlc.available);await post('download-dlc/dsh');await post('enable/dsh');assert.equal(enabled,true);assert.equal((await post('remove-dlc/dsh')).status,409);assert.equal(provider.paused,true);
 }finally{await app?.stop();fs.rmSync(root,{recursive:true,force:true});}
});
