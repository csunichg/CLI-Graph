// Only a build-pinned CLI Graph release and the bundled declarative descriptor
// digest are trusted. The browser never supplies a URL, tag, path, or digest.
// Remote assets are inert JSON, not vendor CLI installers or executable plugins.
import fs from 'node:fs';
const repository='https://github.com/csunichg/CLI-Graph/releases/download/';
const tagPattern=/^v(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})(?:-preview)?$/;
const platforms=new Set(['linux-x64','win32-x64']);
const redirectHosts=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com']);
const officialRedirect=location=>{
 if(typeof location!=='string'||location.length>8192)return null;
 try{const u=new URL(location);return u.protocol==='https:'&&redirectHosts.has(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.hash&&/^\/github-production-release-asset(?:-[a-z0-9]+)?\//.test(u.pathname)?u.href:null;}catch{return null;}
};
export function validateRemoteRelease(doc){
 if(!doc||typeof doc!=='object'||Array.isArray(doc)||Object.keys(doc).length!==2||doc.schema_version!==1||!(doc.release_tag===null||typeof doc.release_tag==='string'&&tagPattern.test(doc.release_tag)))throw Error('INVALID_REMOTE_DLC_RELEASE');
 return doc.release_tag;
}
export function bundledTag(){try{return validateRemoteRelease(JSON.parse(fs.readFileSync(new URL('./remote-process-release-v1.json',import.meta.url),'utf8')));}catch{return null;}}
export function processAssetName(entry,platform){
 if(!platforms.has(platform)||!entry?.platforms?.includes(platform)||!['dsh','kimi-code','minimax-code'].includes(entry.id)||!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(entry.version))throw Error('REMOTE_DLC_PLATFORM_OR_VERSION');
 return 'CLI-Graph-Process-'+entry.id+'-'+entry.version+'-'+platform+'.dlc.json';
}
// Internal transport for fixed process descriptors and separately pinned
// canonical native companion envelopes. No user-supplied release parameters.
export async function fetchPinnedReleaseAsset(release,asset,expectedSize,fetchFn=fetch){
 if(!validateRemoteRelease({schema_version:1,release_tag:release})||typeof asset!=='string'||!/^CLI-Graph-(?:Process|Session)-(?:dsh|kimi-code|minimax-code)-\d{1,6}\.\d{1,6}\.\d{1,6}(?:-dev)?-(?:linux-x64|win32-x64)\.dlc\.json$/.test(asset)||!Number.isSafeInteger(expectedSize)||expectedSize<1||expectedSize>16*1024*1024)throw Error('REMOTE_DLC_UNAVAILABLE');
 const url=repository+release+'/'+asset;
  const signal=AbortSignal.timeout(20000),options={redirect:'manual',credentials:'omit',cache:'no-store',signal,headers:{Accept:'application/octet-stream'}};
  let res,bytes;
  try{
   res=await fetchFn(url,options);
   if([301,302,303,307,308].includes(res.status)){
    const dest=officialRedirect(res.headers.get('location'));await res.body?.cancel();if(!dest)throw Error('REMOTE_DLC_REDIRECT_REJECTED');
    res=await fetchFn(dest,options);
    if([301,302,303,307,308].includes(res.status))throw Error('REMOTE_DLC_REDIRECT_REJECTED');
   }
   if(res.status!==200||!res.body)throw Error('REMOTE_DLC_DOWNLOAD_UNAVAILABLE');
   const length=res.headers.get('content-length');if(length!==null&&(!/^\d{1,8}$/.test(length)||Number(length)!==expectedSize))throw Error('DLC_DIGEST_MISMATCH');
   const pieces=[];let size=0;for await(const piece of res.body){size+=piece.length;if(size>expectedSize)throw Error('DLC_DIGEST_MISMATCH');pieces.push(Buffer.from(piece));}
   if(size!==expectedSize)throw Error('DLC_DIGEST_MISMATCH');bytes=Buffer.concat(pieces,size);
  }catch(e){
   try{await res?.body?.cancel();}catch{}
   // Never return signed CDN redirect URLs, network errors, or response bodies.
   throw Error(['DLC_DIGEST_MISMATCH','REMOTE_DLC_REDIRECT_REJECTED','REMOTE_DLC_DOWNLOAD_UNAVAILABLE'].includes(e?.message)?e.message:'REMOTE_DLC_DOWNLOAD_UNAVAILABLE');
  }
 return bytes;
}
export class RemoteProcessDlc{
 constructor(store,{releaseTag=bundledTag(),fetchFn=fetch}={}){
  this.store=store;this.releaseTag=validateRemoteRelease({schema_version:1,release_tag:releaseTag});this.fetchFn=fetchFn;
 }
 plan(id){
  const entry=this.store.entry(id),state=this.store.status(id).state;
  if(state!=='not_installed'||!this.releaseTag)return {id,available:false,state,reason:!this.releaseTag?'release_unconfigured':state};
  const asset=processAssetName(entry,this.store.platform);
  return {id,available:true,state,release:this.releaseTag,version:entry.version,platform:this.store.platform,asset,size:entry.size};
 }
 async install(id){
  const state=this.store.status(id).state;
  if(state==='installed_disabled')return {id,status:'already_installed',version:this.store.entry(id).version};
  const plan=this.plan(id);if(!plan.available)throw Error('REMOTE_DLC_UNAVAILABLE');
  const bytes=await fetchPinnedReleaseAsset(plan.release,plan.asset,plan.size,this.fetchFn);
  // The pinned store verifies hash, manifest, version and platform before an
  // atomic disabled install. No scanner starts and no existing file replaced.
  return this.store.install(id,bytes);
 }
}
