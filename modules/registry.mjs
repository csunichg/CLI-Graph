import {createHash,timingSafeEqual} from 'node:crypto';
import path from 'node:path';
const ids=/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/,version=/^\d+\.\d+\.\d+$/,digest=/^[a-f0-9]{64}$/;
export const CORE_VERSION='0.1.3',PROTOCOL_VERSION=1;
export const PLATFORMS=Object.freeze(['win32-x64','win32-arm64','linux-x64','linux-arm64']);
const CAPS=Object.freeze(['process_discovery','session_observation','semantic_delegation']);
const keys=['schema_version','id','display_name','version','protocol_version','core_compat','platforms','capabilities','entrypoint','license'];
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(o,ks)=>plain(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const setOf=(a,allow)=>Array.isArray(a)&&a.length>0&&new Set(a).size===a.length&&a.every(x=>allow.includes(x));
export function validateManifest(m){
 if(!exact(m,keys)||m.schema_version!==1||typeof m.id!=='string'||m.id.length>48||!ids.test(m.id)||
 typeof m.display_name!=='string'||m.display_name.length<1||m.display_name.length>64||/[\u0000-\u001f\u007f]/.test(m.display_name)||
 typeof m.version!=='string'||!version.test(m.version)||m.protocol_version!==PROTOCOL_VERSION||
 !exact(m.core_compat,['major','min_minor'])||m.core_compat.major!==0||!Number.isInteger(m.core_compat.min_minor)||m.core_compat.min_minor<1||m.core_compat.min_minor>999||
 !setOf(m.platforms,PLATFORMS)||!setOf(m.capabilities,CAPS)||
 typeof m.entrypoint!=='string'||m.entrypoint.length>160||!/^bin\/[A-Za-z0-9][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9][A-Za-z0-9_.-]*)*$/.test(m.entrypoint)||
 m.entrypoint.split('/').some(p=>p==='.'||p==='..'||p.endsWith('.')||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p))||
 typeof m.license!=='string'||!/^[A-Za-z0-9.+-]{1,40}$/.test(m.license))throw Error('INVALID_MODULE_MANIFEST');
 return structuredClone(m);
}
export function compatible(m,platform,coreVersion=CORE_VERSION){
 if(!version.test(coreVersion))throw Error('INVALID_CORE_VERSION');
 const [major,minor]=coreVersion.split('.').map(Number);
 return m.protocol_version===PROTOCOL_VERSION&&major===m.core_compat.major&&minor>=m.core_compat.min_minor&&m.platforms.includes(platform);
}
export function verifyArtifact(bytes,expected){
 // Expected SHA-256 MUST come from an authenticated/pinned release catalog;
 // self-declared digests or a successful hash alone do not establish trust.
 if(!Buffer.isBuffer(bytes)||typeof expected!=='string'||!digest.test(expected))throw Error('INVALID_TRUSTED_DIGEST');
 return timingSafeEqual(createHash('sha256').update(bytes).digest(),Buffer.from(expected,'hex'));
}
export function entryWithin(root,m){
 m=validateManifest(m);const abs=path.resolve(root),entry=path.resolve(abs,...m.entrypoint.split('/'));
 const rel=path.relative(abs,entry);if(!rel||rel.startsWith('..'+path.sep)||rel==='..'||path.isAbsolute(rel))throw Error('ENTRY_OUTSIDE_MODULE');
 // Path lexical containment only. Installer must separately reject archive
 // symlinks, reparse points, zip traversal and verify realpath before exec.
 return entry;
}
// Planning catalog metadata only. There is no downloader or plugin executor
// here, and a planned DLC must never be shown as installed.
export const CATALOG=Object.freeze([
 Object.freeze({id:'codex',display_name:'Codex CLI',kind:'builtin',priority:0,support:'core_target'}),
 Object.freeze({id:'dsh',display_name:'DSH CLI',kind:'dlc',priority:1,support:'official_entry_verified'}),
 Object.freeze({id:'kimi-code',display_name:'Kimi Code',kind:'dlc',priority:2,support:'legacy_process_verified'}),
 Object.freeze({id:'minimax-code',display_name:'MiniMax Code',kind:'dlc',priority:3,support:'legacy_process_verified'})
]);
/** installed is an allowlisted list supplied by the future verified installer,
 * not arbitrary user profile JSON or a directory scan. Pure state planner only. */
export function modulePlan({profile='core',platform=process.platform+'-'+process.arch,installed=[],enabled=[],disabled=[]}={}){
 if(!['core','developer'].includes(profile)||!PLATFORMS.includes(platform))throw Error('INVALID_PROFILE');
 if(!Array.isArray(installed)||!Array.isArray(enabled)||!Array.isArray(disabled))throw Error('INVALID_PROFILE');
 const byId=new Map();
 for(const raw of installed){const m=validateManifest(raw);if(m.id==='codex'||byId.has(m.id)||!CATALOG.some(c=>c.kind==='dlc'&&c.id===m.id))throw Error('MODULE_ID_NOT_ALLOWED');byId.set(m.id,m);}
 const known=new Set(CATALOG.map(c=>c.id));
 if([...enabled,...disabled].some(x=>typeof x!=='string'||!known.has(x))||new Set(enabled).size!==enabled.length||new Set(disabled).size!==disabled.length||enabled.some(x=>disabled.includes(x)))throw Error('INVALID_MODULE_SELECTION');
 return CATALOG.map(c=>{
  if(c.kind==='builtin'){const on=!disabled.includes(c.id);return {...c,installed:true,enabled:on,status:on?'builtin':'disabled'};}
  const m=byId.get(c.id);
  if(!m)return {...c,installed:false,enabled:false,status:'not_installed'};
  if(!compatible(m,platform))return {...c,installed:true,enabled:false,status:'incompatible'};
  const on=!disabled.includes(c.id)&&(profile==='developer'||enabled.includes(c.id));
  return {...c,installed:true,enabled:on,status:on?'enabled':'disabled',version:m.version,capabilities:[...m.capabilities]};
 });
}

