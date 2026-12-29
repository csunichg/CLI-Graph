// Pure local notification planner. Caller must obtain the user's notification
// permission. Events are never inferred from OS process appearance/exit.
const topics=new Set(['waiting_approval','failed','completed','connection']);
const opaque=/^[a-f0-9]{64}$/;
const moduleId=/^[a-z][a-z0-9-]{0,47}$/;
const receiptActors=new Set(['codex','dsh','kimi-code','minimax-code','local-controller','local-worker']);
const runtimeRef=/^runtime:[a-z][a-z0-9-]{0,47}:[a-f0-9]{64}:[a-f0-9]{64}$/;
const receiptRef=/^receipt:[a-f0-9]{64}$/;
const safe=e=>e&&typeof e==='object'&&typeof e.harness==='string'&&moduleId.test(e.harness)&&typeof e.event_key==='string'&&opaque.test(e.event_key)&&typeof e.task_key==='string'&&opaque.test(e.task_key)&&Number.isSafeInteger(e.occurred_at_ms)&&e.occurred_at_ms>=0;
function taskRef(e){return e&&typeof e.harness==='string'&&moduleId.test(e.harness)&&typeof e.task_key==='string'&&opaque.test(e.task_key)&&typeof e.session_key==='string'&&opaque.test(e.session_key)?'runtime:'+e.harness+':'+e.session_key+':'+e.task_key:null;}
export const notificationLabel=Object.freeze({waiting_approval:'任务正在等待审批',failed:'任务记录失败',completed:'CLI 记录任务结束',connection:'本地图谱连接持续中断，查看诊断'});
export const receiptNotificationLabel=Object.freeze({waiting_approval:'编排器报告等待审批',failed:'编排器报告执行失败',completed:'编排器报告执行结束'});
const minute=n=>Number.isSafeInteger(n)&&n>=0&&n<1440;
const liveMode=m=>m==='live_windows'||m==='live_linux'||m==='live_macos';
export class NotificationGate{
 constructor({recentMs=30000,maxSeen=5000,outageMs=120000,enabledTopics=['waiting_approval','failed','completed']}={}){
  if(!Number.isInteger(recentMs)||recentMs<1000||recentMs>600000||!Number.isInteger(maxSeen)||maxSeen<1||maxSeen>20000||!Number.isSafeInteger(outageMs)||outageMs<1000||outageMs>3600000||!Array.isArray(enabledTopics)||enabledTopics.some(t=>!topics.has(t)))throw Error('INVALID_NOTIFICATION_CONFIG');
  this.recentMs=recentMs;this.maxSeen=maxSeen;this.outageMs=outageMs;this.topics=new Set(enabledTopics);
  this.enabled=false;this.quiet=false;this.quietHours=null;this.scope={module:null,projectKey:null,taskRef:null};
  this.seen=new Set();this.baseline=true;this.receiptBaseline=true;this.enabledAt=0;this.generation=null;this.saturated=false;
  this.wasHealthy=false;this.outageSince=null;this.outageReported=false;
 }
 setEnabled(on,now=Date.now()){this.enabled=on===true;this.enabledAt=now;this.reset();}
 reset(){this.baseline=true;this.receiptBaseline=true;this.seen.clear();this.saturated=false;this.wasHealthy=false;this.outageSince=null;this.outageReported=false;}
 setQuiet(on){this.quiet=on===true;}
 setQuietHours(value){
  if(value===null){this.quietHours=null;return;}
  if(!value||!minute(value.start)||!minute(value.end)||value.start===value.end)throw Error('INVALID_QUIET_HOURS');
  this.quietHours={start:value.start,end:value.end};
 }
 setTopics(values){
  if(!Array.isArray(values)||values.some(x=>!topics.has(x)))throw Error('INVALID_NOTIFICATION_TOPICS');
  const next=new Set(values);if(next.size!==this.topics.size||[...next].some(x=>!this.topics.has(x))){this.topics=next;this.baseline=this.receiptBaseline=true;this.outageSince=null;this.outageReported=false;}
 }
 setScope({module=null,projectKey=null,taskRef=null}={}){
  if(module!==null&&(!moduleId.test(module)||typeof module!=='string')||projectKey!==null&&(typeof projectKey!=='string'||!opaque.test(projectKey))||taskRef!==null&&(typeof taskRef!=='string'||!runtimeRef.test(taskRef)&&!receiptRef.test(taskRef)))throw Error('INVALID_NOTIFICATION_SCOPE');
  const next={module,projectKey,taskRef};if(Object.keys(next).some(k=>next[k]!==this.scope[k])){this.scope=next;this.baseline=this.receiptBaseline=true;}
 }
 isQuiet(now,localMinute){
  if(this.quiet)return true;if(!this.quietHours)return false;
  if(!minute(localMinute)){const d=new Date(now);localMinute=d.getHours()*60+d.getMinutes();}
  const {start,end}=this.quietHours;
  return start<end?localMinute>=start&&localMinute<end:localMinute>=start||localMinute<end;
 }
 remember(id){if(this.seen.has(id))return false;if(this.seen.size>=this.maxSeen){this.saturated=true;return false;}this.seen.add(id);return true;}
 eligible(e,now,quiet){return !quiet&&this.topics.has(e.kind)&&e.time>=this.enabledAt&&e.time<=now&&now-e.time<=this.recentMs;}
 matches(ev,projects){
  if(this.scope.module!==null&&ev.harness!==this.scope.module)return false;
  if(this.scope.taskRef!==null&&ev.ref!==this.scope.taskRef)return false;
  // Current observed session workspace, not historical task ownership.
  if(this.scope.projectKey!==null&&(ev.source!=='runtime'||!ev.ref||!projects.get(ev.ref)?.has(this.scope.projectKey)))return false;
  return true;
 }
 ingest({mode,paused=false,taskObservation=null,taskReceipts=null,processHealth=null,connectionLost=false,now=Date.now(),localMinute=null,generation=null}={}){
  if(!Number.isSafeInteger(now)||!this.enabled)return [];
  if(this.generation!==generation&&generation!==null){this.generation=generation;this.reset();}
  const live=liveMode(mode)&&!paused;const quiet=this.isQuiet(now,localMinute);
  if(!live){this.baseline=this.receiptBaseline=true;this.wasHealthy=false;this.outageSince=null;this.outageReported=false;return [];}
  const grouped=new Map();
  const add=(ev)=>{
   const group=ev.source+':'+ev.harness+':'+ev.kind;
   if(!grouped.has(group))grouped.set(group,{source:ev.source,kind:ev.kind,harness:ev.harness,count:0,task_keys:[],task_refs:[],focus_ref:null,focus_ms:-1});
   const x=grouped.get(group);x.count++;
   if(ev.taskKey&&x.task_keys.length<10)x.task_keys.push(ev.taskKey);
   if(ev.ref&&x.task_refs.length<10)x.task_refs.push(ev.ref);
   if(ev.ref&&ev.time>=x.focus_ms){x.focus_ms=ev.time;x.focus_ref=ev.ref;}
  };
  const runtimeActive=!connectionLost&&taskObservation?.evidence_class==='runtime_metadata'&&taskObservation?.connection_state==='current'&&taskObservation?.truncated!==true&&Array.isArray(taskObservation?.capable_modules);
  if(runtimeActive){
   const projects=new Map();
   for(const t of Array.isArray(taskObservation.tasks)?taskObservation.tasks.slice(0,2000):[]){
    const ref=taskRef(t);if(ref&&t.project_scope==='current_session_workspace'&&Array.isArray(t.project_keys))projects.set(ref,new Set(t.project_keys.filter(k=>typeof k==='string'&&opaque.test(k))));
   }
   const rows=Array.isArray(taskObservation.timeline)?taskObservation.timeline.filter(e=>safe(e)&&taskObservation.capable_modules.includes(e.harness)).slice(-2000):[];
   for(const e of rows){
    const ev={source:'runtime',harness:e.harness,kind:e.kind,time:e.occurred_at_ms,ref:taskRef(e),taskKey:e.task_key};
    if(this.remember('runtime:'+e.harness+':'+e.event_key)&&!this.baseline&&this.eligible(ev,now,quiet)&&this.matches(ev,projects))add(ev);
   }
   this.baseline=false;
  }else this.baseline=true;
  const receiptActive=!connectionLost&&taskReceipts?.evidence==='authenticated_local_orchestrator_report'&&taskReceipts?.state==='enabled'&&Array.isArray(taskReceipts.events);
  if(receiptActive){
   for(const e of taskReceipts.events.slice(-2000)){
    if(!e||typeof e.task_key!=='string'||!opaque.test(e.task_key)||!receiptActors.has(e.from)||!receiptActors.has(e.to)||e.from===e.to||!Number.isSafeInteger(e.sequence)||e.sequence<1||!Number.isSafeInteger(e.received_at_ms)||e.received_at_ms<0)continue;
    // The receiving worker reports these states. All are explicitly labeled
    // orchestrator reports; never claim independent vendor verification.
    const ev={source:'receipt',harness:e.to,kind:e.kind,time:e.received_at_ms,ref:'receipt:'+e.task_key,taskKey:e.task_key};
    const fresh=this.remember('receipt:'+e.task_key+':'+e.sequence);
    if(fresh&&!this.receiptBaseline&&e.actor===e.to&&this.eligible(ev,now,quiet)&&this.matches(ev,new Map()))add(ev);
   }
   this.receiptBaseline=false;
  }else this.receiptBaseline=true;
  // An optional separate fault alert is only for a sustained loss after a
  // previously healthy live observation. No alert from initial startup,
  // disabled sessions, partial metadata, pause, or routine old task events.
  const fault=connectionLost||processHealth==='unavailable'||taskObservation?.evidence_class==='runtime_metadata'&&taskObservation?.connection_state==='stale';
  const healthy=!fault&&(processHealth==='ready'||runtimeActive||receiptActive);
  if(healthy){this.wasHealthy=true;this.outageSince=null;this.outageReported=false;}
  else if(fault&&this.wasHealthy){
   if(this.outageSince===null||now<this.outageSince)this.outageSince=now;
   if(!this.outageReported&&now-this.outageSince>=this.outageMs){
    this.outageReported=true;
    if(this.topics.has('connection')&&!quiet)add({source:'connection',harness:'graph',kind:'connection',time:now,ref:null,taskKey:null});
   }
  }else if(!fault){this.outageSince=null;}
  return [...grouped.values()];
 }
}
