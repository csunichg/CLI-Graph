// Shared module bridge. Physically separate rule descriptors; no
// untrusted plugin execution or registry network calls. Codex defaults to
// enabled; callers may select a vendor-independent scope explicitly.
import fs from 'node:fs';
import {compileDiscoveryRules} from './discovery-rules.mjs';
import {CATALOG} from './registry.mjs';
const known=new Map(CATALOG.map(c=>[c.id,c]));
const paths=new Map([
 ['codex',new URL('./builtin/codex/discovery-v1.json',import.meta.url)],
 ['dsh',new URL('./dlc/dsh/discovery-v1.json',import.meta.url)],
 ['kimi-code',new URL('./dlc/kimi-code/discovery-v1.json',import.meta.url)],
 ['minimax-code',new URL('./dlc/minimax-code/discovery-v1.json',import.meta.url)]
]);
export function nativeProcessPlan({dlcs=[],codexEnabled=true,readFile=p=>fs.readFileSync(p,'utf8'),loadDlc=null,platform="linux"}={}){
 if(typeof codexEnabled!=='boolean')throw Error('INVALID_CODEX_SELECTION');
 if(!Array.isArray(dlcs)||dlcs.length>3||new Set(dlcs).size!==dlcs.length||dlcs.some(x=>typeof x!=='string'||!known.has(x)||known.get(x).kind!=='dlc'))throw Error('INVALID_DLC_SELECTION');
 if(!['linux','win32'].includes(platform))throw Error('INVALID_NATIVE_PLATFORM');
 const enabled=[...(codexEnabled?['codex']:[]),...dlcs].sort(),ruleArgs=[],modules=[];
 // Codex native names are exact known executable basenames; optional script
 // rules remain in their own data files. No native name alone for DSH.
 if(codexEnabled){
  const native=JSON.parse(readFile(new URL(platform==='win32'?'./builtin/codex/native-windows-v1.json':'./builtin/codex/native-v1.json',import.meta.url)));
  if(native.schema_version!==1||native.module_id!=='codex'||Object.keys(native).length!==3||!Array.isArray(native.executable_basenames)||native.executable_basenames.length<1||native.executable_basenames.length>12||new Set(native.executable_basenames).size!==native.executable_basenames.length||native.executable_basenames.some(n=>typeof n!=='string'||!/^codex(?:-[a-z0-9_-]+)?$/.test(n)))throw Error('INVALID_NATIVE_RULES');
  for(const name of native.executable_basenames)ruleArgs.push('--native-role','codex',name,'codex_native');
 }
 for(const id of enabled){
  const data=id!=='codex'&&loadDlc?loadDlc(id):JSON.parse(readFile(paths.get(id)));
  compileDiscoveryRules(id,data); // strictly validate before native arg construction
  for(const r of data.script_processes)for(const host of r.hosts)ruleArgs.push(...(id==='codex'?['--script-role',id,host,r.script_suffix,'codex_launcher']:['--script',id,host,r.script_suffix]));
  // The official Windows desktop wrapper is not a generic JS host. Select a
  // fixed native classifier only when the authenticated DSH DLC is enabled.
  if(platform==='win32'&&id==='dsh')ruleArgs.push('--dsh-desktop-wrapper');
  modules.push(...['--module',id]);
 }
 return {enabled,arguments:[...modules,...ruleArgs],catalog:CATALOG.map(c=>({id:c.id,display_name:c.display_name,kind:c.kind,status:enabled.includes(c.id)?'enabled_development':'not_enabled',enabled:enabled.includes(c.id),capabilities:enabled.includes(c.id)?['process_discovery']:[]}))};
}

