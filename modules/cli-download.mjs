// Explicit package download only. No shell, installation, extraction, scripts,
// npm configuration, credentials, existing CLI replacement or global PATH edit.
import fs from 'node:fs';import path from 'node:path';import {createHash,randomUUID} from 'node:crypto';
import {readOnlyCliCatalog} from './cli-help.mjs';
const registry='https://registry.npmjs.org';
const versionPattern=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-[0-9A-Za-z][0-9A-Za-z.-]{0,63})?$/;
const maxArchive=128*1024*1024;
const errors={bad:'INVALID_DOWNLOAD_METADATA'};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const dir=p=>{const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!same(fs.realpathSync(p),p))throw Error('UNSAFE_DOWNLOAD_DIRECTORY');};
function ensure(p){if(fs.existsSync(p)){dir(p);return;}const parent=path.dirname(p);if(parent===p)throw Error('UNSAFE_DOWNLOAD_DIRECTORY');ensure(parent);fs.mkdirSync(p);dir(p);}
function strictRegistry(url){const u=new URL(url);if(u.origin!==registry||u.username||u.password||u.search||u.hash)throw Error('UNTRUSTED_PACKAGE_URL');return u;}
export function downloadPlan(id,version){
 const e=readOnlyCliCatalog({pathValue:''}).clis.find(x=>x.id===id);
 if(!e||typeof version!=='string'||!versionPattern.test(version))throw Error('SELECT_OFFICIAL_PACKAGE_AND_EXACT_VERSION');
 const basename=e.package.split('/').at(-1);
 return {id,package:e.package,version,metadata_url:registry+'/'+encodeURIComponent(e.package)+'/'+encodeURIComponent(version),tarball_path:'/'+e.package+'/-/'+basename+'-'+version+'.tgz',filename:id+'-'+version+'.tgz',official_help:e.url,action:'download_only',confirmation_required:true};
}
async function streamBounded(res,limit,consume){
 if(!res.ok||!res.body)throw Error('OFFICIAL_DOWNLOAD_FAILED');
 const declared=res.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error('PACKAGE_TOO_LARGE');
 let size=0;for await(const chunk of res.body){size+=chunk.length;if(size>limit)throw Error('PACKAGE_TOO_LARGE');consume(Buffer.from(chunk));}
 if(size===0)throw Error('EMPTY_PACKAGE');return size;
}
export async function officialMetadata(plan,fetchFn=fetch){
 const opts={redirect:'error',credentials:'omit',signal:AbortSignal.timeout(30000),headers:{Accept:'application/json'}};
 const meta=await fetchFn(plan.metadata_url,opts),chunks=[];
 await streamBounded(meta,2*1024*1024,b=>chunks.push(b));
 const doc=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(doc?.name!==plan.package||doc?.version!==plan.version||typeof doc?.dist?.integrity!=='string'||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(doc.dist.integrity)||typeof doc?.dist?.tarball!=='string')throw Error(errors.bad);
 const url=strictRegistry(doc.dist.tarball);if(url.pathname!==plan.tarball_path)throw Error('UNEXPECTED_PACKAGE_PATH');
 return {doc,url};
}
export async function downloadOfficialPackage({id,version,root,confirmed=false,fetchFn=fetch,expectedIntegrity=null}){
 if(confirmed!==true)throw Error('EXPLICIT_DOWNLOAD_CONFIRMATION_REQUIRED');
 const plan=downloadPlan(id,version);const base=path.resolve(root);dir(base);const output=path.join(base,'data','downloads');ensure(output);
 const target=path.join(output,plan.filename);if(fs.existsSync(target))throw Error('DOWNLOAD_ALREADY_EXISTS');
 const {doc,url}=await officialMetadata(plan,fetchFn);if(expectedIntegrity!==null&&doc.dist.integrity!==expectedIntegrity)throw Error('OFFICIAL_METADATA_CHANGED');
 const opts={redirect:'error',credentials:'omit',signal:AbortSignal.timeout(120000),headers:{Accept:'application/json'}};
 const stage=path.join(output,'.download-'+randomUUID());let fd=null,created=false;
 try{
  const res=await fetchFn(url.href,{...opts,headers:{Accept:'application/octet-stream'}});
  fd=fs.openSync(stage,'wx',0o600);created=true;const digest=createHash('sha512');
  const size=await streamBounded(res,maxArchive,b=>{digest.update(b);let at=0;while(at<b.length)at+=fs.writeSync(fd,b,at,b.length-at);});
  fs.closeSync(fd);fd=null;
  if('sha512-'+digest.digest('base64')!==doc.dist.integrity)throw Error('PACKAGE_INTEGRITY_MISMATCH');
  dir(output);fs.linkSync(stage,target);fs.unlinkSync(stage);created=false;
  return {id,version,filename:plan.filename,size_bytes:size,integrity:doc.dist.integrity,status:'downloaded_integrity_checked_not_installed'};
 }finally{if(fd!==null)fs.closeSync(fd);if(created)fs.unlinkSync(stage);}
}
