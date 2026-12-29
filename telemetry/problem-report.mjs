// Strict local projection: the problem report is a small allowlisted summary,
// not a dump of the graph snapshot, raw logs, user paths, or identifiers.
import {diagnosticView} from './diagnostic-view.mjs';
const vendors=['codex','dsh','kimi-code','minimax-code'];
const enumValue=(value,allowed)=>allowed.includes(value)?value:null;
const bool=value=>typeof value==='boolean'?value:null;
const num=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max?value:null;
const tag=value=>typeof value==='string'&&/^v(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})(?:-preview)?$/.test(value)?value:null;
const health=['ready','degraded','unavailable','disabled','no_sources','unknown'];
const states=['builtin','enabled','disabled','enabled_installed','installed_disabled','not_installed','incompatible','incompatible_platform','corrupt_or_unsafe','enabled_development','not_enabled','bundled_available','not_available_or_unsafe'];
const sessionStates=['available','enabled_verified','not_requested','not_packaged','not_installed','incompatible_platform','corrupt_or_unsafe','starting','disabled'];
const launcherStates=['launcher_found_version_unverified','launcher_not_found_on_path'];
const modes=['live_linux','live_windows','live_macos','replay_capture'];
function onlyOne(list,id){const matches=(Array.isArray(list)?list:[]).slice(0,32).filter(e=>e&&e.id===id);return matches.length===1?matches[0]:null;}
export function makeProblemReport(snapshot,{disconnected=false}={}){
 if(snapshot?.mode==='demo'||snapshot?.evidence_class==='synthetic_demo')throw Error('DEMO_REPORT_DISABLED');
 const mode=enumValue(snapshot?.mode,modes),live=mode==='live_linux'||mode==='live_windows'||mode==='live_macos';
 const replay=mode==='replay_capture',processStreams=Array.isArray(snapshot?.process_streams)?snapshot.process_streams.slice(0,16):[];
 const modules=vendors.map(id=>{
  const m=onlyOne(snapshot?.module_catalog,id),c=onlyOne(snapshot?.consumer?.entries,id),s=onlyOne(snapshot?.monitor_mode?.choices,id);
  return {id,process_enabled:bool(m?.enabled),process_state:enumValue(m?.status,states),session_state:enumValue(s?.state??m?.session_module_status,sessionStates),launcher_state:enumValue(c?.launcher_status,launcherStates)};
 });
 // Existing diagnostic projection validates each code, level and ABI field;
 // discard time, project/session/task references, labels and free-form errors.
 const rows=diagnosticView(snapshot?.diagnostic_log).rows,groups=new Map();
 for(const e of rows){
  const value={code:e.code,module:e.module_id,level:e.level,...(e.expected_abi!==undefined?{expected_abi:e.expected_abi,actual_abi:e.actual_abi}:{})};
  const k=JSON.stringify(value),previous=groups.get(k),repeat=num(e.repeat,1000000);
  if(repeat===null)continue;
  if(previous)previous.count=Math.min(1000000,previous.count+repeat);
  else if(groups.size<64)groups.set(k,{...value,count:repeat});
 }
 return {schema_version:1,kind:'cli_graph_sanitized_problem_report',source:live?'live_snapshot':replay?'historical_snapshot':'unavailable',release_tag:tag(snapshot?.build_release_tag),
  platform:mode==='live_linux'?'linux':mode==='live_windows'?'windows':mode==='live_macos'?'macos':null,
  observer:{connection:disconnected?'disconnected':live?'snapshot_available':replay?'historical':'unknown',paused:bool(snapshot?.monitor_control?.paused),scope:enumValue(snapshot?.monitor_mode?.mode,['basic','detailed']),process_health:processStreams.length?enumValue(processStreams[0]?.health,health):null,session_health:enumValue(snapshot?.session_feed?.health,health),usage_state:enumValue(snapshot?.usage_summary?.state,['unknown','observed_partial','stale']),receipt_state:enumValue(snapshot?.task_receipts?.state,['enabled','paused','disabled']),history_enabled:bool(snapshot?.history_retention?.enabled)},
  modules,diagnostics:[...groups.values()].sort((a,b)=>a.code.localeCompare(b.code)||(a.module||'').localeCompare(b.module||'')||a.level.localeCompare(b.level)),
  privacy:{raw_logs:false,session_content:false,identifiers:false,paths:false,credentials:false,token_counts:false,automatic_submission:false}};
}
