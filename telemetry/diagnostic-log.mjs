// Intentionally no arbitrary text or error stack accepted. Human-readable
// explanations are drawn from a static catalog, not upstream error content.
const catalog=Object.freeze({
 collector_start:{level:'info',label:'开始观察工具'},
 collector_stop:{level:'info',label:'已停止观察'},
 collector_connection_lost:{level:'warning',label:'连接中断，系统将尝试重新连接'},
 collector_reconnected:{level:'info',label:'连接已恢复'},
 module_abi_mismatch:{level:'error',label:'CLI 的运行环境版本不兼容'},
 module_not_installed:{level:'info',label:'未安装该工具'},
 module_version_incompatible:{level:'warning',label:'模块版本与主程序不兼容'},
 event_rejected:{level:'warning',label:'收到无法核实的记录，已忽略'},
 usage_partial:{level:'warning',label:'部分用量信息不足，不能得出完整总量'},
 observation_partial:{level:'warning',label:'部分信息暂时读不到，已显示信息仍有效'},
 monitor_paused:{level:'info',label:'已暂停观察，不会关闭正在运行的工具'},
 monitor_resumed:{level:'info',label:'已恢复观察，正在重新检测工具'},
 monitor_resume_failed:{level:'error',label:'恢复观察失败，仍保持暂停'},
 monitor_pause_failed:{level:'error',label:'暂停失败，请检查本地观察服务'}
});
const id=/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/,opaque=/^[a-f0-9]{64}$/;
const exact=(o,ks)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const n=x=>x===null||(Number.isSafeInteger(x)&&x>=0&&x<1000000);
export class DiagnosticLog{
 constructor({maxEntries=500,repeatWithinMs=10000,knownModules=['codex','dsh','kimi-code','minimax-code']}={}){
  if(!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>10000||!Number.isInteger(repeatWithinMs)||repeatWithinMs<0)throw Error('INVALID_LOG_SETTINGS');
  if(!Array.isArray(knownModules)||knownModules.some(x=>typeof x!=='string'||x.length>48||!id.test(x)))throw Error('INVALID_LOG_MODULES');this.known=new Set(knownModules);
  this.maxEntries=maxEntries;this.repeatWithinMs=repeatWithinMs;this.entries=[];this.dropped=0;this.rejected=0;
 }
 append(event){
  if(!exact(event,['code','time_ms','module_id','project_key','task_key','expected_abi','actual_abi'])||!Object.hasOwn(catalog,event.code)||
   !Number.isSafeInteger(event.time_ms)||event.time_ms<0||!(event.module_id===null||typeof event.module_id==='string'&&event.module_id.length<=48&&id.test(event.module_id)&&this.known.has(event.module_id))||
   ![event.project_key,event.task_key].every(k=>k===null||typeof k==='string'&&opaque.test(k))||
   !n(event.expected_abi)||!n(event.actual_abi)||(event.code!=='module_abi_mismatch'&&(event.expected_abi!==null||event.actual_abi!==null))){this.rejected++;throw Error('INVALID_DIAGNOSTIC_EVENT');}
  const match=e=>['code','module_id','project_key','task_key','expected_abi','actual_abi'].every(k=>e[k]===event[k]);
  const last=this.entries.at(-1);
  if(last&&match(last)&&event.time_ms>=last.last_ms&&event.time_ms-last.last_ms<=this.repeatWithinMs){last.last_ms=event.time_ms;last.repeat++;return;}
  const {code,time_ms,module_id,project_key,task_key,expected_abi,actual_abi}=event;
  this.entries.push({code,level:catalog[code].level,label:catalog[code].label,first_ms:time_ms,last_ms:time_ms,module_id,project_key,task_key,expected_abi,actual_abi,repeat:1});
  if(this.entries.length>this.maxEntries){this.entries.shift();this.dropped++;}
 }
 add(code,{time_ms=Date.now(),module_id=null,project_key=null,task_key=null,expected_abi=null,actual_abi=null}={}){this.append({code,time_ms,module_id,project_key,task_key,expected_abi,actual_abi});}
 preview(){return {retention:'memory_only',dropped:this.dropped,rejected:this.rejected,entries:this.entries.map(e=>({...e}))};}
 clear(){this.entries=[];this.dropped=0;this.rejected=0;}
}

