// The discovery DLC is declarative data, not an executable plugin.
// Caller must first authenticate the artifact and validate its manifest.
// No raw argv beyond the separately extracted first script selector is accepted.
const hostSet=new Set(['node','nodejs','bun','deno']);
const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const exact=(o,ks)=>plain(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
export function compileDiscoveryRules(moduleId,data){
 if(!exact(data,['schema_version','module_id','script_processes'])||data.schema_version!==1||data.module_id!==moduleId||
 typeof moduleId!=='string'||!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(moduleId)||
 !Array.isArray(data.script_processes)||data.script_processes.length<1||data.script_processes.length>32)throw Error('INVALID_DISCOVERY_RULES');
 for(const rule of data.script_processes){
  if(!exact(rule,['hosts','script_suffix'])||!Array.isArray(rule.hosts)||rule.hosts.length===0||new Set(rule.hosts).size!==rule.hosts.length||rule.hosts.some(x=>!hostSet.has(x))||
  typeof rule.script_suffix!=='string'||rule.script_suffix.length>180||
  !/^node_modules\/(?:@[a-z0-9][a-z0-9_-]*\/)?[a-z0-9][a-z0-9_.-]*\/(?:[a-zA-Z0-9][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(?:js|mjs|cjs)$/.test(rule.script_suffix)||
  rule.script_suffix.split('/').some(p=>p==='.'||p==='..'))throw Error('INVALID_DISCOVERY_RULE');
 }
 const rules=structuredClone(data.script_processes);
 function norm(s,windows){if(typeof s!=='string'||s.length>32768||s.includes('\0'))return null;const n=s.replaceAll('\\','/');return windows?n.toLowerCase():n;}
 return Object.freeze({
  moduleId,
  isCandidate(executable,{windows=false}={}){const p=norm(executable,windows);if(!p)return false;const host=p.split('/').at(-1).replace(windows?/\.exe$/i:/$^/,'');return rules.some(r=>r.hosts.includes(host));},
  match(executable,scriptSelector,{windows=false}={}){
   if(!this.isCandidate(executable,{windows}))return false;
   const p=norm(scriptSelector,windows);if(!p||(!p.startsWith('/')&&!/^[a-z]:\//i.test(p))||p.split('/').some(x=>x==='.'||x==='..'))return false;
   return rules.some(r=>p.endsWith('/'+(windows?r.script_suffix.toLowerCase():r.script_suffix)));
  }
 });
}
/** Only explicitly enabled module descriptors are consulted. Ambiguous matches
 * are rejected instead of guessing one vendor. */
export function matchEnabledRules(compiled,executable,scriptSelector,options){
 const matches=compiled.filter(rule=>rule.match(executable,scriptSelector,options));
 return matches.length===1?matches[0].moduleId:null;
}

