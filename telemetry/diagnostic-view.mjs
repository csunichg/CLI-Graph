// Browser-safe projection: never export arbitrary text, paths, raw IDs or errors.
const labels=Object.freeze({collector_start:'开始观察工具',collector_stop:'已停止观察',collector_connection_lost:'连接中断，系统将尝试重新连接',collector_reconnected:'连接已恢复',module_abi_mismatch:'CLI 的运行环境版本不兼容',module_not_installed:'未安装该工具',module_version_incompatible:'模块版本与主程序不兼容',event_rejected:'收到无法核实的记录，已忽略',usage_partial:'部分用量信息不足',observation_partial:'部分信息暂时读不到，已显示的信息仍有效',monitor_paused:'已暂停观察，不会关闭实际运行工具',monitor_resumed:'已恢复观察，正在重新检测工具',monitor_resume_failed:'恢复观察失败，仍保持暂停',monitor_pause_failed:'暂停失败，请检查本地服务'});
const modules=Object.freeze({codex:'Codex',dsh:'DSH CLI','kimi-code':'Kimi Code','minimax-code':'MiniMax Code'});
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const abi=x=>Number.isSafeInteger(x)&&x>=0&&x<1000000;
export function diagnosticView(log,{level='all',module='all',project='all',task='all',since=0}={}){
 const entries=(Array.isArray(log?.entries)?log.entries.slice(-500):[]).filter(e=>e&&Object.hasOwn(labels,e.code)&&Number.isSafeInteger(e.last_ms)&&e.last_ms>=0&&Number.isSafeInteger(e.repeat)&&e.repeat>0&&['info','warning','error'].includes(e.level)).map(e=>({
  code:e.code,label:labels[e.code],level:e.level,last_ms:e.last_ms,module_id:Object.hasOwn(modules,e.module_id)?e.module_id:null,
  module:Object.hasOwn(modules,e.module_id)?modules[e.module_id]:null,project_key:hex(e.project_key)?e.project_key:null,task_key:hex(e.task_key)?e.task_key:null,
  repeat:e.repeat,...(e.code==='module_abi_mismatch'&&abi(e.expected_abi)&&abi(e.actual_abi)?{expected_abi:e.expected_abi,actual_abi:e.actual_abi}:{})
 }));
 const select=(value,actual)=>value==='all'||(value==='unknown'?actual===null:value===actual);
 const rows=entries.filter(e=>select(level,e.level)&&select(module,e.module_id)&&select(project,e.project_key)&&select(task,e.task_key)&&e.last_ms>=since).slice(-500);
 return {total:entries.length,projects:[...new Set(entries.map(e=>e.project_key).filter(Boolean))],tasks:[...new Set(entries.map(e=>e.task_key).filter(Boolean))],rows};
}
export function diagnosticExport(rows){
 return {retention:'memory_only',entries:rows.map(({project_key,task_key,module_id,...e})=>({...e,project:project_key?.slice(0,8)??null,task:task_key?.slice(0,8)??null}))};
}
