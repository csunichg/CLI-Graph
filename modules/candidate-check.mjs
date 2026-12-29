// Offline authoring validator. Passing means shape + reviewed test fixtures
// only, never installation trust or runtime support. The pinned installer
// and enabled catalog remain unchanged.
import {createHash} from 'node:crypto';
import {compatible,validateManifest,CORE_VERSION,PROTOCOL_VERSION} from './registry.mjs';
import {compileDiscoveryRules} from './discovery-rules.mjs';
const plain=x=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,ks)=>plain(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const supported=new Set(['linux-x64','win32-x64']),limit=65536;
function parse(bytes){if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>limit)throw Error('CANDIDATE_SIZE_LIMIT');try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('CANDIDATE_INVALID_JSON');}}
const casePath=(p,win)=>typeof p==='string'&&p.length<=512&&!p.includes('\0')&&(win?/^C:\/fixture\//i.test(p.replaceAll('\\','/')):p.startsWith('/fixture/'));
const overlaps=(a,b,win)=>{const x=win?a.toLowerCase():a,y=win?b.toLowerCase():b;return x===y||x.endsWith('/'+y)||y.endsWith('/'+x);};
export function reviewCandidate(packageBytes,fixtureBytes,{knownDiscovery=[]}={}){
 const pkg=parse(packageBytes),fixture=parse(fixtureBytes);
 if(!exact(pkg,['schema_version','format','manifest','discovery'])||pkg.schema_version!==1||pkg.format!=='cli-graph-declarative-dlc-v1')throw Error('CANDIDATE_BAD_PACKAGE');
 const manifest=validateManifest(pkg.manifest);
 if(manifest.id==='codex'||manifest.entrypoint!=='bin/discovery-v1.json'||manifest.capabilities.length!==1||manifest.capabilities[0]!=='process_discovery'||manifest.platforms.some(p=>!supported.has(p)))throw Error('CANDIDATE_PROCESS_ONLY');
 if(manifest.platforms.some(p=>!compatible(manifest,p)))throw Error('CANDIDATE_CORE_INCOMPATIBLE');
 const compiled=compileDiscoveryRules(manifest.id,pkg.discovery);
 if(!exact(fixture,['schema_version','cases'])||fixture.schema_version!==1||!Array.isArray(fixture.cases)||!fixture.cases.length||fixture.cases.length>256)throw Error('CANDIDATE_BAD_FIXTURE');
 const coverage=new Map(manifest.platforms.map(p=>[p,{positive:new Set(),negative:0}]));let failures=0;
 // Validate every declared rule on every declared platform; negative fixtures
 // catch unintended selectors. Inputs are literal synthetic paths only.
 for(const c of fixture.cases){
  if(!exact(c,['platform','executable','script_selector','expected'])||!coverage.has(c.platform)||typeof c.expected!=='boolean')throw Error('CANDIDATE_BAD_CASE');
  const win=c.platform==='win32-x64';if(!casePath(c.executable,win)||!casePath(c.script_selector,win))throw Error('CANDIDATE_SYNTHETIC_PATHS_ONLY');
  const actual=compiled.match(c.executable,c.script_selector,{windows:win});
  if(actual!==c.expected){failures++;continue;}
  if(!actual){coverage.get(c.platform).negative++;continue;}
  for(const [i,rule] of pkg.discovery.script_processes.entries()){
   const isolated=compileDiscoveryRules(manifest.id,{schema_version:1,module_id:manifest.id,script_processes:[rule]});
   if(isolated.match(c.executable,c.script_selector,{windows:win}))coverage.get(c.platform).positive.add(i);
  }
 }
 let uncovered=0;for(const v of coverage.values()){uncovered+=pkg.discovery.script_processes.length-v.positive.size;if(!v.negative)uncovered++;}
 const collisions=[];
 for(const other of knownDiscovery){
  if(!other||other.module_id===manifest.id)continue;compileDiscoveryRules(other.module_id,other);
  for(const platform of manifest.platforms)for(const [i,a] of pkg.discovery.script_processes.entries())for(const b of other.script_processes)if(a.hosts.some(h=>b.hosts.includes(h))&&overlaps(a.script_suffix,b.script_suffix,platform==='win32-x64'))collisions.push({platform,rule:i+1,existing_module:other.module_id});
 }
 return {schema_version:1,module_id:manifest.id,version:manifest.version,protocol_version:PROTOCOL_VERSION,core_version:CORE_VERSION,platforms:[...manifest.platforms],fixture_count:fixture.cases.length,failed_cases:failures,uncovered_requirements:uncovered,collisions,sha256:createHash('sha256').update(packageBytes).digest('hex'),size:packageBytes.length,review_result:failures||uncovered||collisions.length?'needs_revision':'authoring_checks_passed',install_authorized:false,execution_authorized:false,network_used:false};
}
