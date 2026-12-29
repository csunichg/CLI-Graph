// Optional session companion download, disabled after installation. Each
// compiled file must match the core's already pinned inventory and the native
// store's own executable checks. No process launches or consent changes here.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {validateRemoteRelease,bundledTag,fetchPinnedReleaseAsset} from './remote-process-dlc.mjs';
import {nativeAssetName,nativeAssetSize,decodeNativeSession} from './native-session-envelope.mjs';
export class RemoteNativeSessionDlc{
 constructor(store,{releaseTag=bundledTag(),fetchFn=fetch}={}){this.store=store;this.releaseTag=validateRemoteRelease({schema_version:1,release_tag:releaseTag});this.fetchFn=fetchFn;}
 plan(id){
  const e=this.store.entry(id),state=this.store.status(id).state;
  if(state!=='not_installed'||!this.releaseTag)return {id,available:false,state,reason:!this.releaseTag?'release_unconfigured':state};
  return {id,available:true,state,version:e.version,platform:this.store.platform,release:this.releaseTag,asset:nativeAssetName(e,this.store.platform),size:nativeAssetSize(e,this.store.platform)};
 }
 async install(id){
  const state=this.store.status(id).state;
  if(state==='installed_disabled')return {id,status:'already_installed',version:this.store.entry(id).version};
  const p=this.plan(id);if(!p.available)throw Error('REMOTE_SESSION_UNAVAILABLE');
  const bytes=await fetchPinnedReleaseAsset(p.release,p.asset,p.size,this.fetchFn);
  const files=decodeNativeSession(this.store.entry(id),p.platform,bytes);
  const root=fs.realpathSync(os.tmpdir()),stage=fs.mkdtempSync(path.join(root,'cli-graph-session-dlc-'));
  // Only decodeNativeSession's known vendor/platform filenames may be written.
  try{for(const f of files){const file=path.join(stage,f.path);fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file,f.bytes,{flag:'wx',mode:0o600});}return this.store.install(id,stage);}
  finally{fs.rmSync(stage,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
 }
}
