// Canonical bounded native companion transport. The trusted core's per-file
// pinned inventory is authoritative; the untrusted envelope never defines paths
// or executable identity. Decoding never writes files or executes code.
import {createHash} from 'node:crypto';
const vendors=new Set(['dsh','kimi-code','minimax-code']);
const format='cli-graph-native-session-envelope-v1',MAX=16*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function allowed(platform,id){
 if(!vendors.has(id))throw Error('INVALID_SESSION_ASSET_ID');
 if(platform==='linux-x64')return ['README.txt','SHA256SUMS.txt','THIRD_PARTY_NOTICES.md','bin/'+id+'-linux-session-adapter','libraries/AgentSpeed-MIT.txt','manifest.json'].sort();
 if(platform==='win32-x64')return ['AgentSpeed-MIT.txt','GraphSession-'+id+'.deps.json','GraphSession-'+id+'.dll','GraphSession-'+id+'.runtimeconfig.json','README.txt','SHA256SUMS.txt','manifest.json',...(id==='dsh'?['ZstdSharp.dll','ZstdSharp-MIT.txt']:[])].sort();
 throw Error('INVALID_SESSION_ASSET_PLATFORM');
}
function template(entry,platform){
 if(!exact(entry,['id','version','entrypoint','files'])||!vendors.has(entry.id)||!/^0\.\d{1,6}\.\d{1,6}-dev$/.test(entry.version)||!Array.isArray(entry.files))throw Error('INVALID_SESSION_ASSET_INDEX');
 const expected=allowed(platform,entry.id),entrypoint=platform==='linux-x64'?'bin/'+entry.id+'-linux-session-adapter':'GraphSession-'+entry.id+'.dll';
 if(entry.entrypoint!==entrypoint||entry.files.length!==expected.length||JSON.stringify(entry.files.map(f=>f?.path).sort())!==JSON.stringify(expected))throw Error('INVALID_SESSION_ASSET_INVENTORY');
 const files=expected.map(name=>entry.files.find(f=>f.path===name));
 for(const f of files)if(!exact(f,['path','sha256','size'])||typeof f.sha256!=='string'||! /^[a-f0-9]{64}$/.test(f.sha256)||!Number.isSafeInteger(f.size)||f.size<1||f.size>4*1024*1024)throw Error('INVALID_SESSION_ASSET_FILE');
 const doc={schema_version:1,format,id:entry.id,version:entry.version,platform,files:files.map(f=>({path:f.path,base64:''}))};
 const size=Buffer.byteLength(JSON.stringify(doc)+'\n')+files.reduce((n,f)=>n+4*Math.ceil(f.size/3),0);
 if(size>MAX)throw Error('SESSION_ASSET_TOO_LARGE');
 return {doc,files,size};
}
export function nativeAssetName(entry,platform){template(entry,platform);return 'CLI-Graph-Session-'+entry.id+'-'+entry.version+'-'+platform+'.dlc.json';}
export function nativeAssetSize(entry,platform){return template(entry,platform).size;}
function verify(bytes,f){if(!Buffer.isBuffer(bytes)||bytes.length!==f.size||sha(bytes)!==f.sha256)throw Error('SESSION_ASSET_DIGEST_MISMATCH');return bytes;}
export function encodeNativeSession(entry,platform,read){
 const {doc,files,size}=template(entry,platform);
 for(let i=0;i<files.length;i++)doc.files[i].base64=verify(read(files[i].path),files[i]).toString('base64');
 const bytes=Buffer.from(JSON.stringify(doc)+'\n');if(bytes.length!==size)throw Error('INVALID_SESSION_ASSET');return bytes;
}
export function decodeNativeSession(entry,platform,bytes){
 const t=template(entry,platform);if(!Buffer.isBuffer(bytes)||bytes.length!==t.size)throw Error('SESSION_ASSET_SIZE_MISMATCH');
 let doc;try{doc=JSON.parse(bytes.toString('utf8'));}catch{throw Error('INVALID_SESSION_ASSET');}
 if(!exact(doc,['schema_version','format','id','version','platform','files'])||doc.schema_version!==1||doc.format!==format||doc.id!==entry.id||doc.version!==entry.version||doc.platform!==platform||!Array.isArray(doc.files)||doc.files.length!==t.files.length)throw Error('INVALID_SESSION_ASSET');
 const result=[];
 for(let i=0;i<t.files.length;i++){
  const f=t.files[i],v=doc.files[i];if(!exact(v,['path','base64'])||v.path!==f.path||typeof v.base64!=='string'||v.base64.length!==4*Math.ceil(f.size/3))throw Error('INVALID_SESSION_ASSET_FILE');
  const decoded=verify(Buffer.from(v.base64,'base64'),f);if(decoded.toString('base64')!==v.base64)throw Error('INVALID_SESSION_ASSET_ENCODING');t.doc.files[i].base64=v.base64;result.push({path:f.path,bytes:decoded});
 }
 // Canonical encoding rejects duplicates, extra whitespace/properties, hidden
 // paths and alternate encodings even when parsed JSON has the same meaning.
 if(!bytes.equals(Buffer.from(JSON.stringify(t.doc)+'\n')))throw Error('INVALID_SESSION_ASSET_ENCODING');
 return result;
}
