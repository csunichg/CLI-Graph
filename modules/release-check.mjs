// Read-only, user-triggered release discovery. Never trusts release-supplied URLs,
// downloads files, or reads credentials/configuration. Compatibility below means
// a matching published archive, not a promise that the host has all dependencies.
export const RELEASE_PAGE='https://github.com/csunichg/CLI-Graph/releases';
const ENDPOINT='https://api.github.com/repos/csunichg/CLI-Graph/releases?per_page=30';
const CAP=2*1024*1024;
function parse(tag){
 const m=typeof tag==='string'&&/^v(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(-preview)?$/.exec(tag);
 return m?{tag,n:m.slice(1,4).map(Number),preview:!!m[4]}:null;
}
function compare(a,b){for(let i=0;i<3;i++){if(a.n[i]!==b.n[i])return a.n[i]-b.n[i];}return Number(b.preview)-Number(a.preview);}
function archiveNames(tag,platform,arch){
 if(arch!=='x64')return [];
 if(platform==='win32')return ['CLI-Graph-Windows-x64-'+tag+'.zip','CLI-Graph-Windows-x64-slim-'+tag+'.zip'];
 if(platform==='linux')return ['CLI-Graph-Linux-x64-'+tag+'.tar.gz','CLI-Graph-Linux-x64-slim-'+tag+'.tar.gz'];
 return [];
}
export function assessReleases(tag,releases,{platform=process.platform,arch=process.arch}={}){
 const current=parse(tag);if(!current)return {state:'unknown_build',current:null,latest:null};
 if(!archiveNames(tag,platform,arch).length)return {state:'unsupported_platform',current:tag,latest:null};
 if(!Array.isArray(releases)||releases.length>30)throw Error('INVALID_RELEASE_RESPONSE');
 let latest=null;
 for(const r of releases){
  const v=parse(r?.tag_name);
  if(!v||r.draft!==false||r.prerelease!==v.preview||(!current.preview&&v.preview)||!Array.isArray(r.assets))continue;
  if(!archiveNames(v.tag,platform,arch).some(name=>r.assets.some(a=>a?.name===name&&a.state==='uploaded'&&Number.isSafeInteger(a.size)&&a.size>0)))continue;
  if(!latest||compare(v,latest)>0)latest=v;
 }
 return {state:latest&&compare(latest,current)>0?'available':'none_found',current:tag,latest:latest?.tag??null};
}
export async function checkRelease(tag,{platform=process.platform,arch=process.arch,fetchFn=fetch}={}){
 if(!parse(tag)||!archiveNames(tag,platform,arch).length)return assessReleases(tag,[],{platform,arch});
 try{
  const res=await fetchFn(ENDPOINT,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'application/vnd.github+json','User-Agent':'CLI-Graph-release-check'},signal:AbortSignal.timeout(8000)});
  if(!res.ok||!res.body)throw Error('UNAVAILABLE');
  const reader=res.body.getReader(),chunks=[];let bytes=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>CAP)throw Error('RESPONSE_LIMIT');chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return assessReleases(tag,JSON.parse(Buffer.concat(chunks).toString('utf8')),{platform,arch});
 }catch{return {state:'unavailable',current:tag,latest:null};}
}
