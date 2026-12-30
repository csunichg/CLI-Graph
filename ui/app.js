'use strict';
import {processView,graphLayout,routeEdgePaths,isFreshRelation,NW,NH} from '/process-view.mjs';
import {diagnosticView,diagnosticExport} from '/diagnostic-view.mjs';
const $=id=>document.getElementById(id);
const themeMedia=matchMedia('(prefers-color-scheme: dark)');
let themeChoice=null;
try{const stored=localStorage.getItem('cliGraphTheme');if(stored==='light'||stored==='dark')themeChoice=stored;}catch{}
function setTheme(theme){document.documentElement.dataset.theme=theme;$('themeToggle').setAttribute('aria-pressed',String(theme==='dark'));$('themeLabel').textContent=theme==='dark'?'浅色':'深色';}
setTheme(themeChoice||(themeMedia.matches?'dark':'light'));
$('themeToggle').addEventListener('click',()=>{themeChoice=document.documentElement.dataset.theme==='dark'?'light':'dark';setTheme(themeChoice);try{localStorage.setItem('cliGraphTheme',themeChoice);}catch{}});
themeMedia.addEventListener('change',()=>{if(!themeChoice)setTheme(themeMedia.matches?'dark':'light');});
const SVG='http://www.w3.org/2000/svg';
const names={'codex':'Codex','kimi-code':'Kimi Code','minimax-code':'MiniMax Code','dsh':'DSH CLI'};
const roles={codex_launcher:'启动器',codex_native:'CLI 本体',codex_app_server:'后台服务',codex_exec:'执行进程',codex_desktop:'桌面端进程'};
const roleLabel=n=>roles[n?.runtime_role]||'角色未知';
const titleFor=n=>(names[n.harness]||n.harness)+(n.runtime_role?' · '+roleLabel(n):'');
const stateText={observed:'已检测到',stale:'暂未检测到',exited:'已退出',closed:'已关闭',ready:'正常',degraded:'部分信息可见',unavailable:'连接中断',no_sources:'未找到可用数据',disabled:'未启用',unknown:'未知',generating:'生成中',tools:'工具执行',idle:'记录显示空闲'};
const nodesById=new Map(),edgesById=new Map();let current=null,selected=null,replayInitialized=false;
let token=location.hash.slice(1);
try{if(/^[a-f0-9]{64}$/.test(token)){sessionStorage.setItem('cliGraphToken',token);history.replaceState(null,'',location.pathname);}else token=sessionStorage.getItem('cliGraphToken')||'';}catch{}
const label=x=>stateText[x]||x||'未知';
const clock=new Intl.DateTimeFormat("zh-CN",{hour:"numeric",minute:"numeric",second:"numeric",hour12:false});
const humanTime=x=>{if(!Number.isFinite(x)||x<=0)return '—';try{return clock.format(x);}catch{return '—';}};
const elem=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
function svgElement(tag,attrs={},text){const e=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!==undefined)e.textContent=text;return e;}
function badge(e,txt,kind='neutral'){e.textContent=txt;e.className='badge '+kind;}
const vendors=()=>new Set([...document.querySelectorAll('.vendor input[value]:checked')].map(x=>x.value));
const fullView=()=>processView([...nodesById.values()],[...edgesById.values()],{raw:$('rawProcesses').checked});
let previousModuleKey='';
function syncModuleFilters(){
 if(!Array.isArray(current?.module_catalog))return;
 const mods=current.module_catalog.filter(m=>m.enabled===true&&typeof m.id==='string'&&Object.hasOwn(names,m.id));
 const key=mods.map(m=>m.id).join('|');if(key===previousModuleKey)return;
 const existing=vendors(),holder=document.querySelector('.vendor-filters');if(!holder)return;
 const had=previousModuleKey!=='';holder.replaceChildren();
 for(const m of mods){
  const lab=elem('label',undefined,'vendor'),input=elem('input');input.type='checkbox';input.value=m.id;input.checked=!had||existing.has(m.id);
  const dot=elem('i',undefined,m.id==='kimi-code'?'kimi':m.id==='minimax-code'?'mini':m.id);
  input.addEventListener('change',()=>{if(current)render();});lab.append(input,dot,document.createTextNode(names[m.id]));holder.append(lab);
 }
 previousModuleKey=key;
}
function flatten(){nodesById.clear();edgesById.clear();for(const s of current?.process_streams||[]){for(const n of s.nodes||[])nodesById.set(n.id,n);for(const e of s.edges||[])edgesById.set(e.id,e);}}
function displayed(){
 const enabled=vendors(),hist=$('history').checked,pv=fullView();$('graphViewDetails').querySelector('summary').textContent='筛选'+(($('rawProcesses').checked||hist||[...document.querySelectorAll('.vendor-filters input')].some(e=>!e.closest('label').hidden&&!e.checked))?' · 已启用':'');
 const nodes=pv.nodes.filter(n=>enabled.has(n.harness)&&(hist||n.status==='observed'));
 nodes.sort((a,b)=>(b.status==='observed')-(a.status==='observed')||b.last_seen_ms-a.last_seen_ms||a.id.localeCompare(b.id));
 const visible=nodes.slice(0,350),ids=new Set(visible.map(n=>n.id));
 const edges=pv.edges.filter(e=>e.kind==='process_ancestry'&&e.confidence==='confirmed'&&ids.has(e.from)&&ids.has(e.to)&&(hist||e.status==='observed'));
 return {...pv,nodes:visible,edges,hidden:nodes.length-visible.length};
}
let graphPressed=false;
$('graph').addEventListener('pointerdown',()=>{graphPressed=true;});
for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,()=>{graphPressed=false;},true);
function choose(kind,id){$('inspectStatus').textContent='';selected={kind,id};$('inspectorDetails').open=true;renderGraph();renderDetail();$('inspectorDetails').querySelector('summary').focus({preventScroll:true});}
function accessible(e,kind,id){e.setAttribute('tabindex','0');e.setAttribute('role','button');e.dataset.key=kind+':'+id;e.addEventListener('click',ev=>{ev.stopPropagation();choose(kind,id);});e.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();choose(kind,id);}});}
let routeGeometryKey='',routeGeometry=new Map();
// Preserve SVG nodes, keyboard focus and animations between identical Mac samples.
let graphKey=null;
const graphTimes=new Map();
function renderGraph(metrics){
 if(!current||graphPressed||$('page-overview').hidden)return;
 const svg=$('graph'),canvas=$('graphScroll'),ds=metrics??displayed(),oldFocused=document.activeElement?.dataset?.key;
 const enabled=[...vendors()],raw=$('rawProcesses').checked,width=canvas.clientWidth;
 const key=current.mode==='live_macos'?JSON.stringify([
  width,enabled,raw,selected?.kind,selected?.id,
  ds.nodes.map(n=>[n.id,n.process.pid,n.harness,n.runtime_role,n.status,n.first_seen_ms,ds.byRuntime.has(n.id)]),
  ds.edges.map(e=>[e.id,e.from,e.to,e.status,isFreshRelation(e,current.mode,current.timestamp_ms)])
 ]):null;
 if(key!==null&&key===graphKey){
  for(const n of ds.nodes){
   const line=graphTimes.get(n.id);
   if(!line)continue;
   const time=humanTime(n.last_seen_ms);
   if(line.time!==time){line.el.textContent='最后检测 '+time+' · 任务情况未知';line.time=time;}
  }
  return;
 }
 graphKey=null;graphTimes.clear();
 const layout=graphLayout(ds.nodes,Math.min(width,1100),enabled),{positions}=layout;layout.overflow=layout.naturalWidth>canvas.clientWidth;
 const scroll=canvas.scrollLeft;svg.replaceChildren();svg.toggleAttribute('hidden',ds.nodes.length===0);$('empty').hidden=ds.nodes.length>0;
 svg.setAttribute('width',layout.width);svg.setAttribute('height',layout.height);svg.setAttribute('viewBox','0 0 '+layout.width+' '+layout.height);
 $('scrollHint').textContent=layout.overflow?'向右滚动查看更多节点 · 点击查看证据':'自动适应 · 点击节点或连线查看证据';
 const def=svgElement('defs');const arrow=svgElement('marker',{id:'arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'});arrow.append(svgElement('path',{d:'M0 0 L10 5 L0 10z',class:'arrow-point'}));def.append(arrow);svg.append(def);
 for(const lane of layout.lanes)svg.append(svgElement('text',{x:lane.x,y:28,class:'lane'},(names[lane.h]||lane.h).toUpperCase()));
 const geometryKey=JSON.stringify([[...positions.entries()].map(([id,p])=>[id,p.x,p.y]),ds.edges.map(e=>[e.id,e.from,e.to]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
 if(geometryKey!==routeGeometryKey){routeGeometry=routeEdgePaths(ds.edges,positions);routeGeometryKey=geometryKey;}
 const routes=routeGeometry;
 for(const e of ds.edges){
  const route=routes.get(e.id);if(!route)continue;
  const d=route.d;
  const path=svgElement('path',{d,class:'graph-edge '+e.status+(selected?.kind==='edge'&&selected.id===e.id?' selected':''),'data-route':route.fallback?'fallback':'routed','marker-end':'url(#arrow)'});
  const fresh=isFreshRelation(e,current.mode,current.timestamp_ms);
  path.append(svgElement('title',{},names[nodesById.get(e.from)?.harness]+' → '+names[nodesById.get(e.to)?.harness]+'：OS 祖先关系'+(fresh?' / 新观察（非任务传输）':'')));
  accessible(path,'edge',e.id);svg.append(path);
  if(fresh)svg.append(svgElement('path',{d,class:'edge-flow','aria-hidden':'true'}));
  const hit=svgElement('path',{d,class:'edge-hit'});hit.addEventListener('click',ev=>{ev.stopPropagation();choose('edge',e.id);});svg.append(hit);
 }
 for(const n of ds.nodes){
  const p=positions.get(n.id),isSelected=selected?.kind==='node'&&selected.id===n.id;
  const group=svgElement('g',{transform:'translate('+p.x+','+p.y+')',class:'node-group '+(n.status==='observed'?'':'inactive'),'aria-label':titleFor(n)+' PID '+n.process.pid+' '+label(n.status)});
  group.append(svgElement('rect',{width:NW,height:NH,rx:10,class:'node-box '+n.harness+(n.runtime_role==='codex_app_server'?' backend':'')+(isSelected?' selected':'')}));
  group.append(svgElement('circle',{cx:15,cy:19,r:4,class:'node-dot '+n.harness}));
  group.append(svgElement('text',{x:27,y:24,class:'node-title'},titleFor(n)));
  group.append(svgElement('text',{x:13,y:44,class:'node-meta'},(current.mode==='live_macos'||$('rawProcesses').checked?'PID '+n.process.pid+' · ':'')+label(n.status)));
  const merged=ds.byRuntime.has(n.id)&&!raw,time=humanTime(n.last_seen_ms);
  const el=svgElement('text',{x:13,y:61,class:'node-sub'},merged?'已合并启动器 · 任务情况未知':'最后检测 '+time+' · 任务情况未知');
  if(key!==null&&!merged)graphTimes.set(n.id,{el,time});
  group.append(el);
  accessible(group,'node',n.id);svg.append(group);
 }
 graphKey=key;
 canvas.scrollLeft=scroll;
 if(oldFocused){const replacement=[...svg.querySelectorAll('[data-key]')].find(el=>el.dataset.key===oldFocused);replacement?.focus({preventScroll:true});}
}
function addDetail(container,pairs){const dl=elem('dl');for(const [k,v] of pairs){dl.append(elem('dt',k),elem('dd',String(v??'未知')));}container.append(dl);}
function moveProcess(step,focus){
 const nodes=displayed().nodes;
 const i=nodes.findIndex(n=>n.id===selected?.id);
 if(!nodes.length){$('inspectorDetails').open=true;renderDetail();return;}
 const target=nodes[i<0?(step<0?nodes.length-1:0):(i+step+nodes.length)%nodes.length];
 choose('node',target.id);
 if(focus&&!focus.disabled)focus.focus({preventScroll:true});
}
$('prevProcess').onclick=e=>moveProcess(-1,e.currentTarget);
$('nextProcess').onclick=e=>moveProcess(1,e.currentTarget);
$('inspectOpen').onclick=()=>{
 if($('inspectorDetails').open)$('inspectorDetails').open=false;
 else moveProcess(1);
};
$('inspectorDetails').addEventListener('toggle',()=>{
 const open=$('inspectorDetails').open;
 if(open&&!$('sourceDetails').dataset.initialized){
  $('sourceDetails').open=true;$('sourceDetails').dataset.initialized='1';
 }
 $('inspectOpen').setAttribute('aria-expanded',String(open));
 $('inspectOpen').textContent=open?'关闭详情':'进程详情';
 if(!open)$('inspectStatus').textContent='';
});
$('copyProcess').onclick=async()=>{
 const n=nodesById.get(selected?.id);
 if(!n)return;
 const pid=String(n.process.pid);
 try{await navigator.clipboard.writeText(pid);$('inspectStatus').textContent='已复制 PID '+pid;}
 catch{$('inspectStatus').textContent='请手动复制 PID '+pid;}
};
function renderDetail(){
 const count=$('inspectorDetails').open?displayed().nodes.length:0;
 $('prevProcess').disabled=$('nextProcess').disabled=count<1||(count===1&&selected?.kind==='node');
 $('copyProcess').disabled=selected?.kind!=='node'||!nodesById.has(selected.id);
 const d=$('detail');
 const selection=window.getSelection?.();
 if(selection&&!selection.isCollapsed&&d.contains(selection.anchorNode)&&d.dataset.selected===selected?.id)return;
 d.dataset.selected=selected?.id||'';
 d.replaceChildren();
 if(!selected){d.append(elem('p',count?'点击卡片或连线查看详情，包括进程编号、启动时间和证据。':'没有可见进程，请检查筛选条件或启动 CLI。'));return;}
 if(selected.kind==='node'){
  const n=nodesById.get(selected.id);if(!n){selected=null;$('inspectStatus').textContent='所选进程已移出记录';renderDetail();return;}
  d.append(elem('div',titleFor(n)+' · '+label(n.status),'title'));
  addDetail(d,[['进程角色',roleLabel(n)],['进程编号（PID）',n.process.pid],['启动时间（微秒）',n.process.start_time_us],['首次观察',humanTime(n.first_seen_ms)],['最后观察',humanTime(n.last_seen_ms)],['任务情况','暂无可核实的任务状态'],['退出证据',n.exit_reason||'—']]);
  const link=fullView().byRuntime.get(n.id);
  if(link)addDetail(d,[['启动器 PID',link.launcher.process.pid],['启动器启动时间',link.launcher.process.start_time_us],['OS 直接父子证据',link.edge.evidence_refs.join(', ')]]);
 }else{
  const e=edgesById.get(selected.id);if(!e){selected=null;renderDetail();return;}
  const a=nodesById.get(e.from),b=nodesById.get(e.to);
  d.append(elem('div',(names[a?.harness]||'未知')+' → '+(names[b?.harness]||'未知'),'title'));
  addDetail(d,[['关系类型','系统启动关系（不是任务分发）'],['证据状态','已核实'],['当前状态',label(e.status)],['父子 PID',(a?.process.pid??'—')+' → '+(b?.process.pid??'—')],['原始链路长度',(e.os_path?.length||1)-1],['首次观察',humanTime(e.first_seen_ms)],['最后观察',humanTime(e.last_seen_ms)],['证据引用',(e.evidence_refs||[]).join(', ')]]);
 }
}
let sourceKey='';
function renderSources(){
 const s=$('sources');const p=current?.process_streams?.[0],q=current?.session_feed;
 const partitions=Array.isArray(q?.partitions)?q.partitions.filter(x=>Array.isArray(x.modules)&&x.modules.every(m=>Object.hasOwn(names,m))).map(x=>[x.modules.map(m=>names[m]).join(' / ')+' 会话',x.health]):[];
 const sources=[[(current?.mode==='live_macos'||p?.context?.source==='cli-graph-macos-modular'?'macOS 系统进程':current?.mode==='live_linux'||['agentspeed-linux-p1','cli-graph-linux-modular'].includes(p?.context?.source)?'Linux 系统进程':'Windows 系统进程'),p?.health||'unavailable'],['本地会话信息',q?.health||'unavailable'],...partitions,['实际任务分发','unknown']];
 const key=JSON.stringify(sources);
 if(sourceKey===key)return;
 sourceKey=key;s.replaceChildren();
 for(const [index,[name,value]] of sources.entries()){
  const page=index===0?'diagnostics':index===sources.length-1?'tasks':'sessions';
  const row=elem('button',undefined,'source'),b=elem('span');
  row.type='button';
  row.title={diagnostics:'查看诊断日志',tasks:'查看任务与回执',sessions:'查看会话与用量'}[page];
  row.onclick=()=>{activatePage(page);if(page==='diagnostics')$('diagnosticsDetails').open=true;};
  badge(b,label(value),['ready','degraded','unavailable'].includes(value)?value:'neutral');row.append(elem('span',name),b);s.append(row);
 }
}
function renderSessions(){
 const list=$('sessionList'),q=current?.session_feed;list.replaceChildren();
 badge($('sessionHealth'),label(q?.health),['ready','degraded','unavailable'].includes(q?.health)?q.health:'neutral');
 const selectedVendors=vendors(),hist=$('history').checked;
 const nodes=(q?.nodes||[]).filter(n=>selectedVendors.has(n.harness)&&(hist||n.status==='observed')).slice(0,200);
 if(!nodes.length){list.append(elem('p','暂无观察会话（或当前为回放模式）','muted'));return;}
 for(const n of nodes){const box=elem('div',undefined,'session-card '+n.status);box.append(elem('strong',names[n.harness]),elem('span',label(n.phase)+' · '+label(n.status),'phase'),elem('small','会话 '+String(n.id).split(':').at(-1).slice(0,12)+'   '+humanTime(n.last_seen_ms)));list.append(box);}
}
let exportable=[];
const tokenFormat=new Intl.NumberFormat('zh-CN');
const number=x=>Number.isSafeInteger(x)&&x>=0?tokenFormat.format(x):'未知';
function renderUsageDetails(u){
 if(!$('usageDetails').open)return;
 const rows=$('usageDetailRows');rows.replaceChildren();const hint=$('usageGroupHint'),group=$('usageGroup').value;
 if(!u||!['observed_partial','stale'].includes(u.state)){hint.textContent='未接入可核验的用量信息';rows.append(elem('p','暂无明细。','muted'));return;}
 let groups,unknown=null,titleForGroup;
 if(group==='task'){groups=u.by_task;unknown=u.unattributed_task;hint.textContent='仅有明确响应与任务 ID 的用量可以关联。';titleForGroup=k=>{const [h,,t]=k.split(':');return (names[h]||'工具')+' · 任务 #'+anon(t);};}
 else if(group==='workspace'){groups=u.by_current_workspace;unknown=u.unattributed_current_workspace;hint.textContent='按当前会话工作区归组，不是历史项目计费。';titleForGroup=projectLabel;}
 else if(group==='session'){groups=u.by_session;hint.textContent='匿名会话编号；不可由进程推断。';titleForGroup=k=>{const [h,id]=k.split(':');return (names[h]||'工具')+' · 会话 #'+anon(id);};}
 else if(group==='model'){groups=u.by_model;hint.textContent='模型身份仅用匿名编号显示。';titleForGroup=k=>{const [h,id]=k.split(':');return (names[h]||'工具')+' · 模型 '+(id==='unknown'?'未知':'#'+anon(id));};}
 else if(group==='time'){groups=u.by_time_window;hint.textContent='截止最后一次采集的近 1 小时、24 小时、7 天（区间重叠，不相加）。'+(u.future_timestamp_records?' 有 '+u.future_timestamp_records+' 条时间异常记录不纳入时间统计。':'');titleForGroup=k=>({hour:'最近 1 小时',day:'最近 24 小时',week:'最近 7 天'})[k]||'未知时间';}
 else{groups=u.by_module;hint.textContent='按工具归总已观察的部分用量。';titleForGroup=k=>names[k]||'未知工具';}
 if(u.state==='stale')hint.textContent+=' 已断开，显示上次记录。';
 if(u.truncated)hint.textContent+=' 已达到记录上限。';
 const safe=(Array.isArray(groups)?groups:[]).filter(g=>typeof g?.key==='string'&&g.key.length<=200&&Number.isSafeInteger(g.records)&&(g.records>0||group==='time'&&g.records===0));
 function add(g,title){const box=elem('div',undefined,'usage-detail-card');box.append(elem('strong',title),elem('span',number(g.known_token_sum)+' Token · '+number(g.records)+' 条记录','usage-detail-total'),elem('small','输入 '+number(g.counts?.input)+' · 输出 '+number(g.counts?.output)),elem('small','缓存读取 '+number(g.counts?.cache_read)+' · 缓存写入 '+number(g.counts?.cache_write)+' · 推理 '+number(g.counts?.reasoning)));rows.append(box);}
 for(const g of safe.slice(0,60))add(g,titleForGroup(g.key));
 if(unknown?.records>0)add(unknown,group==='workspace'?'未分组或多个工作区':'无法对应任务');
 if(safe.length>60)rows.append(elem('p','仅显示前 60 组；总计仍包含全部已观察记录。','muted'));
 if(!safe.length&&!unknown?.records)rows.append(elem('p','该维度没有足够的核实信息。','muted'));
}
$('usageGroup').addEventListener('change',()=>renderUsageDetails(current?.usage_summary));
$('usageDetails').addEventListener('toggle',()=>renderUsageDetails(current?.usage_summary));
function renderTelemetry(){
 const u=current?.usage_summary;renderUsageDetails(u);
 $('usageTotal').textContent=Number.isSafeInteger(u?.known_token_sum)&&u.known_token_sum>=0?number(u.known_token_sum):'未统计';
 $('usageFreshness').hidden=u?.state!=='stale';$('usageNote').textContent=u?.state==='stale'?'上次观察的部分数据（已断开）':u?.state==='observed_partial'?'已核实的部分用量，不是额度':'未接入可核验的用量源';
 if(u?.counts&&u.state!=='unknown')$('usageTotal').title='输入 '+number(u.counts.input)+' · 输出 '+number(u.counts.output)+' · 缓存读取 '+number(u.counts.cache_read)+'（缓存不额外计入总量）';else $('usageTotal').removeAttribute('title');
 renderDiagnostic();
}
const diagLevels={info:'提示',warning:'警告',error:'错误'};
let clearingDiagnostic=false;
function syncDiagOptions(id,keys){
 const el=$(id),old=el.value,previous=[...el.options].map(x=>x.value).slice(2);
 if(previous.join('|')===keys.join('|'))return;
 while(el.options.length>2)el.remove(2);
 for(const key of keys){const option=elem('option',key.slice(0,8));option.value=key;el.append(option);}
 if(![...el.options].some(x=>x.value===old)&&old!=='all'&&old!=='unknown'){const option=elem('option',old.slice(0,8)+'（未在当前记录中）');option.value=old;el.append(option);}
 el.value=old;
}
function renderDiagnostic(){
 const log=current?.diagnostic_log,list=$('diagnosticList');list.replaceChildren();
 const since=$('diagTime').value==='all'?0:Math.max(0,Date.now()-Number($('diagTime').value));
 const view=diagnosticView(log,{level:$('diagLevel').value,module:$('diagModule').value,project:$('diagProject').value,task:$('diagTask').value,since});
 syncDiagOptions('diagProject',view.projects);syncDiagOptions('diagTask',view.tasks);
 $('diagnosticFilterDetails').querySelector('summary').textContent='更多筛选'+(['diagLevel','diagModule','diagTime','diagProject','diagTask'].some(id=>$(id).value!=='all')?' · 已启用':'');
 exportable=diagnosticExport(view.rows).entries;
 $('exportDiagnostic').disabled=exportable.length===0;
 $('clearDiagnostic').disabled=clearingDiagnostic||log?.clear_supported!==true||view.total===0;
 $('logSummary').textContent=Array.isArray(log?.entries)?'显示 '+exportable.length+' / '+view.total+' 条脱敏提示 · 仅内存':'当前采集模式还未提供结构化日志';
 if(!exportable.length){list.append(elem('p','没有符合筛选条件的诊断事件。','muted'));return;}
 for(const e of [...exportable].reverse()){
  const detail=(e.module||'观察服务')+' · '+diagLevels[e.level]+(e.project?' · 工作区 '+e.project:'')+(e.task?' · 任务 '+e.task:'');
  const abi=e.expected_abi!==undefined?'（需要 ABI '+e.expected_abi+'，实际 '+e.actual_abi+'；使用兼容的独立 CLI 运行环境，不更改全局 Node。）':'';
  const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',humanTime(e.last_ms),'log-time'),elem('strong',e.label+abi+(e.repeat>1?' ×'+e.repeat:'')),elem('span',detail,'muted'));list.append(row);
 }
}
for(const el of document.querySelectorAll('#diagnosticFilters select'))el.addEventListener('change',renderDiagnostic);
$('clearDiagnostic').addEventListener('click',async()=>{
 if(clearingDiagnostic||!confirm('清空当前服务的全部内存诊断记录？不会删除厂商日志或已导出的文件。'))return;
 clearingDiagnostic=true;$('clearDiagnostic').disabled=true;
 try{const r=await fetch('/api/diagnostics/clear',{method:'POST',headers:{'X-Graph-Token':token}});if(!r.ok)throw Error();$('diagActionStatus').textContent='已清空。新的诊断事件仍会记录。';}
 catch{$('diagActionStatus').textContent='清空失败，日志未确认删除。';}finally{clearingDiagnostic=false;}
});
$('exportDiagnostic').addEventListener('click',()=>{
 if(!exportable.length)return;
 const blob=new Blob([JSON.stringify({retention:'memory_only',entries:exportable},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
 const a=elem('a');a.href=url;a.download='CLI-Graph-diagnostics.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
// Only certified metadata is projected here; OS graph nodes remain separate.
const taskStateNames={dispatched:'已分发',accepted:'已接收',running:'执行中',waiting_approval:'等待审批',completed:'已结束（CLI 记录）',failed:'失败',cancelled:'已取消',interrupted:'已中断',ended_unknown:'结束结果未知',unknown:'未知'};
const taskEventNames={dispatched:'已分发',accepted:'已接收',started:'任务开始',step_started:'步骤开始',waiting_approval:'等待审批',resumed:'继续执行',completed:'CLI 记录任务结束',failed:'失败',cancelled:'取消',interrupted:'中断',ended_unknown:'任务结束，结果未知',result_returned:'已观察到结果返回'};
const anon=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)?x.slice(0,8):'未知';
let frozenTasks=null,selectedTask=null,selectedReceipt=null,projectTaskSnapshot=null,taskModuleLoading=false;
async function ensureTaskProjection(){if(projectTaskSnapshot||taskModuleLoading)return;taskModuleLoading=true;try{const mod=await import('/task-timeline.mjs');projectTaskSnapshot=mod.projectTaskSnapshot;}catch{}finally{taskModuleLoading=false;if(current)renderTasks();}}
const sessionIds=()=>((current?.session_feed?.nodes)||[]).filter(n=>n.status==='observed'&&typeof n.id==='string').map(n=>({harness:n.harness,session_key:n.id.split(':').at(-1)}));
function taskFilteredView(){
 const real=current?.task_observation;
 if(!frozenTasks)return real;
 const data=frozenTasks.data;
 if(!projectTaskSnapshot)return {...data,mode:'historical'};
 const at=frozenTasks.times[Number($('timelineSlider').value)];
 try{return {...projectTaskSnapshot({events:data.timeline,projectBindings:data.project_bindings,sessionLinks:[],observations:frozenTasks.observations,enabledModules:frozenTasks.enabled,capableModules:data.capable_modules,truncated:data.truncated,at_ms:at}),connection_state:'historical'};}catch{return {...data,mode:'historical'};}
}
let projectAliasKey=null,projectAliasBusy=false;
const projectAliasFor=k=>(current?.project_preferences?.aliases||[]).find(x=>x.project_key===k&&typeof x.alias==='string')?.alias||'';
const projectLabel=k=>{const a=projectAliasFor(k);return a?a+' · #'+anon(k):'工作区 #'+anon(k);};
function syncProjectAlias(data){
 const panel=$('projectAliasPanel'),editor=$('projectAliasEditor'),scope=$('projectAliasScope'),input=$('projectAliasInput');
 panel.hidden=!data||!!frozenTasks;const selected=$('projectFilter').value,preferences=current?.project_preferences;
 const enabled=preferences?.enabled===true&&data?.project_identity_scope==='device_local'&&data.connection_state==='current'&&!current?.monitor_control?.paused;
 const canEdit=enabled&&anon(selected)!=='未知'&&(data.project_bindings||[]).some(x=>x.project_key===selected);
 scope.textContent=preferences?.error?'本机别名存储不可用。':preferences?.enabled?'工作区匿名编号仅在此设备持久保存。别名不写入诊断日志。':'默认不保存工作区编号。启用“记住工作区”启动选项后可设置本机别名。';
 editor.hidden=!canEdit;input.disabled=projectAliasBusy;$('projectAliasSave').disabled=!canEdit||projectAliasBusy;$('projectAliasClear').disabled=!canEdit||projectAliasBusy||!projectAliasFor(selected);
 if(projectAliasKey!==(canEdit?selected:null)){projectAliasKey=canEdit?selected:null;input.value=canEdit?projectAliasFor(selected):'';$('projectAliasStatus').textContent='';}
}
async function saveProjectAlias(clear=false){
 const key=projectAliasKey;if(!key||projectAliasBusy)return;
 const alias=clear?null:$('projectAliasInput').value.trim();
 if(alias!==null&&(!alias||[...alias].length>40||/[\p{Cc}\p{Cf}\/\\]/u.test(alias))){$('projectAliasStatus').textContent='请输入 1–40 个字符的普通名称，不要填写路径。';return;}
 projectAliasBusy=true;syncProjectAlias(current?.task_observation);
 try{const r=await fetch('/api/projects/alias',{method:'POST',headers:{'X-Graph-Token':token,'Content-Type':'application/json'},body:JSON.stringify({project_key:key,alias}),cache:'no-store'});
  if(!r.ok)throw Error();const next=await r.json();if(current)current={...current,project_preferences:next};if(projectAliasKey===key){$('projectAliasInput').value=alias||'';$('projectAliasStatus').textContent=clear?'别名已清除。':'别名已保存到此设备。';}
 }catch{$('projectAliasStatus').textContent='别名未保存，请确认正在实时观察该工作区。';}
 finally{projectAliasBusy=false;renderTasks();}
}
$('projectAliasSave').addEventListener('click',()=>saveProjectAlias());
$('projectAliasClear').addEventListener('click',()=>saveProjectAlias(true));
function syncProjectOptions(data){
 const select=$('projectFilter'),before=select.value,keys=[...new Set((data?.project_bindings||[]).map(x=>x.project_key).filter(x=>anon(x)!=='未知'))].sort();
 const desired=['all','unknown',...keys];if([...select.options].map(o=>o.value).join('|')!==desired.join('|')){
  select.replaceChildren();for(const k of desired){const o=elem('option',k==='all'?'全部工作区':k==='unknown'?'未分组':projectLabel(k));o.value=k;select.append(o);}select.value=desired.includes(before)?before:'all';
 }
 for(const option of select.options)if(anon(option.value)!=='未知')option.textContent=projectLabel(option.value);
 select.disabled=!!frozenTasks;syncProjectAlias(data);
}
function renderTasks(){
 const data=taskFilteredView(),list=$('taskList'),timeline=$('taskTimeline'),lineage=$('sessionLineage');list.replaceChildren();timeline.replaceChildren();lineage.replaceChildren();lineage.hidden=true;
 const supported=data&&Array.isArray(data.capable_modules)&&data.capable_modules.length>0;
 $('freezeTimeline').disabled=!!frozenTasks||!supported||!Array.isArray(data.timeline)||data.timeline.length===0;
 $('resumeTimeline').disabled=!frozenTasks;$('timelineControls').hidden=!frozenTasks;$('clearTaskFilter').hidden=!selectedTask;
 $('timelineMode').textContent=frozenTasks?'历史浏览（采集仍在继续）':'实时观察';
 if(!supported){$('taskSummary').textContent='当前采集模式未接通可信任务事件';badge($('taskConnection'),'未知','neutral');list.append(elem('p','进程仍可观察，但暂不能确认它们在执行哪个任务。','muted'));timeline.append(elem('p','没有可核实的任务记录。','muted'));syncProjectOptions(null);return;}
 if(frozenTasks){const at=frozenTasks.times[Number($('timelineSlider').value)];$('timelineAt').textContent=humanTime(at);}
 syncProjectOptions(data);
 const project=frozenTasks?'all':$('projectFilter').value,status=$('taskStateFilter').value;
 const tasks=(data.tasks||[]).filter(t=>Object.hasOwn(taskStateNames,t.state)&&anon(t.task_key)!=='未知'&&anon(t.session_key)!=='未知'&&(project==='all'||(project==='unknown'?!t.project_keys?.length:t.project_keys?.includes(project)))&&(status==='all'||t.state===status));
 const ids=new Set(tasks.map(t=>t.harness+':'+t.session_key+':'+t.task_key));
 $('taskSummary').textContent=(data.tasks?.length||0)+' 个有记录的任务 · '+(data.truncated?'部分历史记录已达到保留上限':'仅显示已核实的生命周期事件')+(data.connection_state==='stale'?' · 连接中断，显示上次记录':data.connection_state==='partial'?' · 部分模块采集不可用，其他模块仍在更新':'');
 badge($('taskConnection'),frozenTasks?'历史浏览':data.connection_state==='stale'?'连接中断':data.connection_state==='partial'?'部分可见':data.tasks?.length?'已核实记录':'暂无记录',frozenTasks?'replay':data.connection_state==='stale'?'unavailable':data.connection_state==='partial'?'degraded':data.tasks?.length?'ready':'neutral');
 if(!tasks.length)list.append(elem('p','没有符合当前筛选条件的任务记录。','muted'));
 const visibleTasks=tasks.slice(0,120);if(selectedTask&&!visibleTasks.some(t=>t.harness+':'+t.session_key+':'+t.task_key===selectedTask)){const chosen=tasks.find(t=>t.harness+':'+t.session_key+':'+t.task_key===selectedTask);if(chosen)visibleTasks.unshift(chosen);}
 for(const t of visibleTasks){
  const id=t.harness+':'+t.session_key+':'+t.task_key,card=elem('button',undefined,'task-card'+(selectedTask===id?' selected':''));card.type='button';card.dataset.taskRef='runtime:'+id;
  card.append(elem('strong',(names[t.harness]||'工具')+' · 任务 '+anon(t.task_key)),elem('span',(data.connection_state==='stale'||t.freshness==='stale'?'上次记录：':t.freshness==='recent_record'?'近期记录：':'')+taskStateNames[t.state],'task-state '+t.state),elem('small',(t.project_keys?.length?t.project_keys.map(projectLabel).join(' / '):'未分组')+' · '+humanTime(t.last_ms)));
  const taskUsage=!frozenTasks&&(current?.usage_summary?.by_task||[]).find(x=>x.key===id);
  if(taskUsage)card.append(elem('small',(current?.usage_summary?.state==='stale'?'上次观察：':'已匹配用量：')+number(taskUsage.known_token_sum)+' Token（部分）'));
  if(t.missing_start||t.conflict)card.append(elem('small',t.conflict?'记录存在冲突，不猜测状态':'开始记录未读取到，状态仅来自已观察事件','muted'));
  card.addEventListener('click',()=>{selectedTask=selectedTask===id?null:id;if(selectedTask)$('taskTimelineDetails').open=true;renderTasks();});list.append(card);
 }
 const events=(data.timeline||[]).filter(e=>Object.hasOwn(taskEventNames,e.kind)&&ids.has(e.harness+':'+e.session_key+':'+e.task_key)&&(!selectedTask||selectedTask===e.harness+':'+e.session_key+':'+e.task_key)).slice(-100);
 if(!events.length)timeline.append(elem('p','没有符合筛选条件的事件。','muted'));
 for(const e of [...events].reverse()){const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',humanTime(e.occurred_at_ms),'log-time'),elem('strong',taskEventNames[e.kind]),elem('span',(names[e.harness]||'工具')+' · '+anon(e.task_key),'muted'));timeline.append(row);}
 const links=data.session_links||[];if(links.length&&!frozenTasks){lineage.hidden=false;lineage.append(elem('h3','已核实的父子会话关系（非任务传输）'));for(const l of links.slice(0,30))lineage.append(elem('p',(names[l.harness]||'工具')+' · '+anon(l.parent_session_key)+' → '+anon(l.child_session_key),'muted'));}
}
$('freezeTimeline').addEventListener('click',()=>{
 $('taskTimelineDetails').open=true;const data=current?.task_observation;if(!data?.timeline?.length)return;
 const times=[...new Set(data.timeline.map(x=>x.occurred_at_ms))].sort((a,b)=>a-b);
 frozenTasks={data:structuredClone(data),times,observations:sessionIds(),enabled:current?.monitor_mode?.mode==='detailed'?[...current.monitor_mode.session_modules]:(current.module_catalog||[]).filter(m=>m.enabled).map(m=>m.id)};
 const slider=$('timelineSlider');slider.max=String(times.length-1);slider.value=slider.max;slider.disabled=!projectTaskSnapshot;ensureTaskProjection().then(()=>{if(frozenTasks)slider.disabled=!projectTaskSnapshot;});renderTasks();
});
$('resumeTimeline').addEventListener('click',()=>{frozenTasks=null;selectedTask=null;renderTasks();});
$('timelineSlider').addEventListener('input',()=>renderTasks());
$('projectFilter').addEventListener('change',()=>{selectedTask=null;renderTasks();});
$('taskStateFilter').addEventListener('change',()=>{selectedTask=null;renderTasks();});
$('clearTaskFilter').addEventListener('click',()=>{selectedTask=null;renderTasks();});
let notificationGate=null,notificationLabels=null,receiptNotificationLabels=null,activeNotice=null,notifyBusy=false,monitorBusy=false;
function updateMonitorButton(){
 const c=current?.monitor_control,b=$('pauseMonitoring');b.disabled=monitorBusy||monitorScopeBusy||monitorDisconnected||c?.supported!==true||current?.consumer?.started===false;b.textContent=c?.paused?'恢复监控':'暂停监控';b.title=c?.supported?'暂停会停止本程序采集，不会关闭你的 CLI':'当前观察模式暂不支持暂停';
}
$('pauseMonitoring').addEventListener('click',async()=>{
 const c=current?.monitor_control;if(c?.supported!==true||monitorBusy||monitorScopeBusy||monitorDisconnected||current?.consumer?.started===false)return;monitorBusy=true;updateMonitorButton();
 try{const action=c.paused?'resume':'pause';const r=await fetch('/api/monitor/'+action,{method:'POST',headers:{'X-Graph-Token':token},cache:'no-store'});if(!r.ok)throw Error('monitor control failed');const next=await r.json();current={...current,monitor_control:next};updateMonitorButton();$('notice').textContent=next.paused?'监控已暂停，正在运行的 CLI 不会被关闭。':'正在重新检测工具，暂停期间不补造退出记录。';}
 catch{$('notice').textContent='监控操作未确认，请稍后查看连接状态。';}
 finally{monitorBusy=false;updateMonitorButton();}
});
const notificationTaskRef=t=>t&&Object.hasOwn(names,t.harness)&&anon(t.session_key)!=='未知'&&anon(t.task_key)!=='未知'?'runtime:'+t.harness+':'+t.session_key+':'+t.task_key:null;
function notificationOptions(select,rows,allText){
 const prior=select.value||'all',before=select.selectedOptions[0]?.textContent||'';
 const desired=[['all',allText],...rows];
 // A disappeared selection must not silently broaden to all tasks/projects.
 if(prior!=='all'&&!desired.some(x=>x[0]===prior))desired.push([prior,before.replace(/（当前不可见）$/,'')+'（当前不可见）']);
 const key=JSON.stringify(desired),old=JSON.stringify([...select.options].map(x=>[x.value,x.textContent]));
 if(key!==old){select.replaceChildren();for(const [v,label] of desired){const o=elem('option',label);o.value=v;select.append(o);}select.value=prior;}
}
function syncNotificationOptions(){
 const runtime=current?.task_observation,receipts=current?.task_receipts;
 const mods=new Set([...(current?.module_catalog||[]).filter(x=>x.enabled).map(x=>x.id),...(runtime?.capable_modules||[]),...(receipts?.tasks||[]).flatMap(t=>[t.from,t.to])]);
 notificationOptions($('notifyModule'),[...mods].filter(m=>Object.hasOwn(receiptNames,m)).sort().map(m=>[m,receiptNames[m]]),'全部工具');
 const projects=[...new Set((runtime?.project_bindings||[]).map(x=>x.project_key).filter(k=>anon(k)!=='未知'))].sort();
 notificationOptions($('notifyProject'),projects.map(k=>[k,projectLabel(k)]),'全部工作区');
 const taskRows=(runtime?.tasks||[]).slice(0,200).map(t=>[notificationTaskRef(t),(names[t.harness]||'工具')+' · '+anon(t.task_key)]).filter(x=>x[0]);
 for(const t of (receipts?.tasks||[]).slice(0,128))if(anon(t.task_key)!=='未知'&&Object.hasOwn(receiptNames,t.to))taskRows.push(['receipt:'+t.task_key,'编排器回执 · '+receiptNames[t.to]+' · '+anon(t.task_key)]);
 const unique=[...new Map(taskRows).entries()];
 notificationOptions($('notifyTask'),unique,'全部任务');
}
function timeMinute(s){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))return null;const [h,m]=s.split(':').map(Number);return h*60+m;}
function applyNotificationSettings(){
 if(!notificationGate)return true;
 const hours=$('notifyQuietHours').checked,start=timeMinute($('notifyQuietStart').value),end=timeMinute($('notifyQuietEnd').value);
 if(hours&&(start===null||end===null||start===end)){notificationGate.setQuiet(true);closeNotice();$('notifySettingsStatus').textContent='请选择不同的有效开始与结束时间；修正前保持勿扰。';return false;}
 try{
  const val=id=>$(id).value==='all'?null:$(id).value;
  notificationGate.setScope({module:val('notifyModule'),projectKey:val('notifyProject'),taskRef:val('notifyTask')});
  notificationGate.setTopics([...document.querySelectorAll('.notify-topic:checked')].map(e=>e.value));
  notificationGate.setQuiet($('notifyQuiet').checked);notificationGate.setQuietHours(hours?{start,end}:null);
  $('notifySettingsStatus').textContent='范围已应用 · 本机时间 · 不补发旧事件';return true;
 }catch{notificationGate.setQuiet(true);closeNotice();$('notifySettingsStatus').textContent='通知范围暂不可用，请重新选择；修正前保持勿扰。';return false;}
}
for(const e of document.querySelectorAll('#notifySettings select,#notifySettings input'))e.addEventListener('change',applyNotificationSettings);
function closeNotice(){if(activeNotice){activeNotice.onclick=null;try{activeNotice.close();}catch{}activeNotice=null;}}
$('notifyToggle').addEventListener('click',async()=>{
 if(notifyBusy)return;
 if(notificationGate?.enabled){notificationGate.setEnabled(false);closeNotice();$('notifyToggle').textContent='本机通知：关闭';$('notifyQuiet').disabled=true;$('notifyStatus').textContent='页面开启时可用 · 默认关闭';return;}
 if(!('Notification' in window)){ $('notifyStatus').textContent='此浏览器不支持本机通知。';return; }
 const epoch=monitorScopeEpoch;notifyBusy=true;$('notifyToggle').disabled=true;
 try{
  const p=Notification.permission==='granted'?'granted':await Notification.requestPermission();if(p!=='granted'){ $('notifyStatus').textContent='未获得通知权限，保持关闭。';return; }
  const mod=await import('/notification-gate.mjs');if(epoch!==monitorScopeEpoch)return;notificationGate=new mod.NotificationGate();notificationLabels=mod.notificationLabel;receiptNotificationLabels=mod.receiptNotificationLabel;
  syncNotificationOptions();if(!applyNotificationSettings())return;
  notificationGate.setEnabled(true);$('notifyToggle').textContent='本机通知：开启';$('notifyQuiet').disabled=false;$('notifyStatus').textContent='只提醒新事件，点击通知查看任务或诊断。';observeNotifications();
 }catch{$('notifyStatus').textContent='此观察模式无法开启本机通知。';}
 finally{notifyBusy=false;$('notifyToggle').disabled=false;}
});
$('notifyQuiet').addEventListener('change',()=>{applyNotificationSettings();if($('notifyQuiet').checked)closeNotice();});
function locateNotification(group){
 window.focus();
 if(group.source==='connection'){activatePage('diagnostics',{focus:false});$('diagnosticsDetails').open=true;$('diagnosticsDetails').scrollIntoView({block:'start'});return;}
 activatePage('tasks',{focus:false});
 const ref=group.focus_ref;
 if(group.source==='runtime'&&typeof ref==='string'&&ref.startsWith('runtime:')){
  const id=ref.slice(8),exists=(current?.task_observation?.tasks||[]).some(t=>notificationTaskRef(t)===ref);
  frozenTasks=null;selectedTask=exists?id:null;$('taskTimelineDetails').open=true;$('projectFilter').value='all';$('taskStateFilter').value='all';renderTasks();
  const card=[...$('taskList').querySelectorAll('[data-task-ref]')].find(x=>x.dataset.taskRef===ref);
  (card||$('taskTimeline')).scrollIntoView({block:'center'});if(!exists)$('notifyStatus').textContent='该任务已不在当前观察窗口，已定位到实时记录。';
 }else if(group.source==='receipt'&&typeof ref==='string'&&ref.startsWith('receipt:')){
  const key=ref.slice(8),exists=(current?.task_receipts?.tasks||[]).some(t=>t.task_key===key);
  selectedReceipt=exists?key:null;$('receiptEventDetails').open=true;renderReceipts();const row=[...$('receiptList').querySelectorAll('[data-task-ref]')].find(x=>x.dataset.taskRef===ref);
  (row||$('receiptPanel')).scrollIntoView({block:'center'});if(!exists)$('notifyStatus').textContent='该回执已不在当前观察窗口。';
 }else {$('taskTimelineDetails').open=true;$('taskTimeline').scrollIntoView({block:'start'});}
}
function observeNotifications(connectionLost=false){
 if(!notificationGate?.enabled)return;
 if(Notification.permission!=='granted'){notificationGate.setEnabled(false);closeNotice();$('notifyToggle').textContent='本机通知：关闭';$('notifyQuiet').disabled=true;return;}
 if(current?.monitor_control?.paused)closeNotice();
 const groups=notificationGate.ingest({mode:current?.mode,paused:current?.monitor_control?.paused===true,taskObservation:current?.task_observation,taskReceipts:current?.task_receipts,processHealth:current?.process_streams?.[0]?.health,connectionLost,now:Date.now(),generation:current?.monitor_control?.generation??0});
 if(!groups.length)return;
 const count=groups.reduce((sum,x)=>sum+x.count,0),body=groups.slice(0,3).map(x=>x.source==='connection'?notificationLabels.connection:(receiptNames[x.harness]||'工具')+' · '+(x.source==='receipt'?receiptNotificationLabels[x.kind]:notificationLabels[x.kind])+(x.count>1?' ×'+x.count:'')).join('；')+(groups.length>3?'；另有 '+(groups.length-3)+' 组':'');
 const target=[...groups].filter(x=>x.focus_ref).sort((a,b)=>b.focus_ms-a.focus_ms)[0]||groups[0];
 try{closeNotice();const notice=new Notification(count===1?'CLI Graph 状态提醒':'CLI Graph · '+count+' 项状态更新',{body,tag:'cli-graph-task-update'});activeNotice=notice;notice.onclick=()=>{try{locateNotification(target);}finally{closeNotice();}};}catch{$('notifyStatus').textContent='本机通知暂不可用，仍可在图谱查看记录。';}
}
const officialCliLinks={codex:'https://github.com/openai/codex#quickstart',dsh:'https://github.com/deepseek-ai/deepseek-harness','kimi-code':'https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html','minimax-code':'https://github.com/MiniMax-AI/minimax-code/blob/main/docs/installation.md'};
let previousCliHelpKey='';
function renderCliHelp(){
 const holder=$('cliHelpList'),data=current?.cli_help,key=JSON.stringify([data,current?.module_catalog]);if(key===previousCliHelpKey)return;previousCliHelpKey=key;const expanded=new Set([...holder.querySelectorAll('.cli-advanced[open]')].map(n=>n.dataset.cli));holder.replaceChildren();
 if(!Array.isArray(data?.clis)){ $('cliHelpSummary').textContent='当前观察模式未提供安装检查';holder.append(elem('p','可以从官方文档安装相应 CLI。','muted'));return; }
 const moduleStatus=new Map((current.module_catalog||[]).map(m=>[m.id,m]));
 $('cliHelpSummary').textContent='已找到 '+data.clis.filter(c=>c.launcher_status==='launcher_found_version_unverified').length+' 个启动器 · 版本需单独核对';
 for(const c of data.clis.filter(x=>Object.hasOwn(officialCliLinks,x.id))){
  const card=elem('div',undefined,'cli-help-card'),name=names[c.id]||c.id,title=elem('strong',name.endsWith(' CLI')?name:name+' CLI'),status=elem('span',c.launcher_status==='launcher_found_version_unverified'?'找到启动器，版本未核实':'未在 PATH 中找到启动器','muted');
  card.append(title,status);const mod=moduleStatus.get(c.id);
  if(mod)card.append(elem('small',mod.kind==='builtin'?(mod.enabled?'内置功能模块':'内置功能模块 · 未启用'):({enabled_installed:'DLC 已安装并启用',installed_disabled:'DLC 已安装 · 未启用',not_installed:'可选 DLC · 未安装',incompatible_platform:'DLC 此平台暂不兼容',corrupt_or_unsafe:'DLC 文件损坏或不安全',enabled_development:'开发模式已启用',not_enabled:'可选 DLC · 当前未启用'}[mod.status]||'可选 DLC · 状态未知')));
  if(mod?.session_module_status){const statusText={enabled_verified:'会话采集：已核验并启用',not_requested:'会话采集：未启用（需单独选择）',not_installed:'会话采集：尚未安装独立模块',corrupt_or_unsafe:'会话采集：模块校验失败，未执行',incompatible_platform:'会话采集：本平台不兼容',starting:'会话采集：正在检查'};card.append(elem('small',statusText[mod.session_module_status]||'会话采集：状态未知'));}
  const link=elem('a','官方获取与安装说明','button-link');link.href=officialCliLinks[c.id];link.target='_blank';link.rel='noopener noreferrer';card.append(link);
  const advanced=elem('details',undefined,'disclosure cli-advanced');advanced.dataset.cli=c.id;advanced.open=expanded.has(c.id);advanced.append(elem('summary','手动安装与版本检查'));const help=typeof c.note==='string'?c.note:'';if(help)advanced.append(elem('p',help,'caption'));
  const command=({codex:'codex --version',dsh:'dsh --version','kimi-code':'kimi --version','minimax-code':'mcode --version'})[c.id];if(command){const line=elem('code',command,'cli-verify');advanced.append(line);}
  const download=elem('small','仅下载官方 npm 压缩包（不自动安装）','muted');const versionField=elem('input');versionField.placeholder='准确版本，如 1.2.3';versionField.setAttribute('aria-label','准确版本');versionField.maxLength=84;
  const copy=elem('button','复制下载命令');copy.type='button';const downloadStatus=elem('small','先在官方网站选择版本；确认后在 CLI Graph 目录终端运行。','caption');
  copy.addEventListener('click',async()=>{const v=versionField.value.trim();if(!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-[0-9A-Za-z][0-9A-Za-z.-]{0,63})?$/.test(v)){downloadStatus.textContent='请输入官方提供的准确版本号。';return;}const cmd='node scripts/cli-download.mjs download '+c.id+' '+v+' --confirm';try{await navigator.clipboard.writeText(cmd);downloadStatus.textContent='已复制。运行命令前请确认版本与下载操作；不会安装。';}catch{downloadStatus.textContent=cmd;}});
  const line=elem('div',undefined,'cli-download-line');line.append(versionField,copy);advanced.append(download,line,downloadStatus);card.append(advanced);holder.append(card);
 }
}
const receiptNames={...names,'local-controller':'本机编排器','local-worker':'本机工作进程'};
const receiptKinds={dispatched:'任务已发送',accepted:'任务已接收',started:'开始执行',waiting_approval:'等待审批',approved:'已批准（回执）',denied:'已拒绝（回执）',completed:'执行方报告完成',failed:'执行方报告失败',cancelled:'已取消',result_returned:'已返回结果'};
function renderReceipts(disconnected=false){
 const data=current?.task_receipts,list=$('receiptList'),events=$('receiptEvents');list.replaceChildren();events.replaceChildren();$('clearReceiptFilter').hidden=!selectedReceipt;
 const active=data?.state==='enabled'&&!disconnected&&!current?.monitor_control?.paused;
 badge($('receiptState'),disconnected?'连接中断':data?.state==='paused'?'已暂停':active?'已启用':'未启用',active?'ready':'neutral');
 $('receiptSummary').textContent=active||data?.state==='paused'||disconnected?'仅显示经本机授权编排器报告的回执；命令包装的结束表示进程退出结果，不等同模型任务成功。图谱不会执行或批准任务。'+(data?.at_capacity?' 本次记录已达上限。':''):'等待明确的编排器回执；不从启动关系猜测任务';
 if(!data?.tasks?.length){list.append(elem('p',active?'正在等待明确的任务分发回执。':'启动时选择 --receipts 才会接收本机编排器回执。','muted'));events.append(elem('p','暂无回执。','muted'));return;}
 $('clearReceiptFilter').hidden=!selectedReceipt;
 const visible=data.tasks.slice(0,100);if(selectedReceipt&&!visible.some(t=>t.task_key===selectedReceipt)){const chosen=data.tasks.find(t=>t.task_key===selectedReceipt);if(chosen)visible.unshift(chosen);}
 for(const t of visible){
  if(!Object.hasOwn(receiptNames,t.from)||!Object.hasOwn(receiptNames,t.to)||!Object.hasOwn(receiptKinds,t.state))continue;
  const row=elem('div',undefined,'receipt-row'+(selectedReceipt===t.task_key?' selected':''));row.dataset.taskRef='receipt:'+t.task_key;const chain=elem('div',undefined,'receipt-chain');
  const start=elem('strong',receiptNames[t.from],'receipt-node'),end=elem('strong',receiptNames[t.to],'receipt-node');
  const returned=t.state==='result_returned',age=Date.now()-t.last_ms,flow=active&&!frozenTasks&&age>=0&&age<5000&&['dispatched','result_returned'].includes(t.state);
  const edge=elem('div',undefined,'receipt-edge'+(returned?' reverse':'')+(flow?' moving':''));
  edge.append(elem('span',returned?'←':'→','receipt-arrow'));chain.append(start,edge,end);
  row.append(chain,elem('small','任务 '+anon(t.task_key)+' · '+receiptKinds[t.state]+' · '+humanTime(t.last_ms),'muted'));row.tabIndex=0;row.setAttribute('role','button');row.setAttribute('aria-label','查看任务 '+anon(t.task_key)+' 的传递记录');const select=()=>{selectedReceipt=t.task_key;$('receiptEventDetails').open=true;renderReceipts();};row.addEventListener('click',select);row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}});list.append(row);
 }
 for(const e of [...(data.events||[])].reverse().filter(e=>!selectedReceipt||e.task_key===selectedReceipt).slice(0,80)){
  if(!Object.hasOwn(receiptNames,e.actor)||!Object.hasOwn(receiptKinds,e.kind))continue;
  const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',humanTime(e.received_at_ms),'log-time'),elem('strong',receiptKinds[e.kind]),elem('span',receiptNames[e.actor]+' · '+anon(e.task_key),'muted'));events.append(row);
 }
}
$('clearReceiptFilter').addEventListener('click',()=>{selectedReceipt=null;renderReceipts();});
// Historical archive is deliberately separate from current graph/tasks and notification input.
let archivePreview=null,archiveBusy=false,archiveExportRows=[];
const archiveSources={runtime_metadata:'CLI 记录',orchestrator_report:'编排器回执',diagnostic:'诊断'};
function archiveRecordLabel(r){if(r.source==='runtime_metadata')return taskEventNames[r.kind];
 if(r.source==='orchestrator_report')return receiptKinds[r.kind];
 if(r.source==='diagnostic'){const v=diagnosticView({entries:[{code:r.kind,level:'info',last_ms:r.time_ms,repeat:r.repeat,module_id:r.actor}]}).rows;return v[0]?.label;}return null;}
function syncArchiveStatus(){
 const a=current?.history_retention;
 $('archiveStatus').textContent=a?.failed?'保留失败，实时观察不受影响':a?.enabled?'本地保留 · '+a.requested_days+' 天':'默认仅内存';
 $('archiveEnable').disabled=archiveBusy||!!a?.enabled;$('archiveDays').disabled=archiveBusy||!!a?.enabled;
 $('archiveDisable').disabled=archiveBusy||!(a?.enabled||a?.failed);$('archiveClear').disabled=archiveBusy||!a?.enabled;
}
function showArchive(){
 const list=$('archiveRows');list.replaceChildren();archiveExportRows=[];
 if(!archivePreview){list.append(elem('p','未加载历史。','muted'));$('archiveExport').disabled=true;return;}
 const source=$('archiveSource').value,records=Array.isArray(archivePreview.records)?archivePreview.records:[];
 const matched=records.filter(r=>Object.hasOwn(archiveSources,r.source)&&!!archiveRecordLabel(r)&&Number.isSafeInteger(r.time_ms)&&(source==='all'||r.source===source));
 archiveExportRows=matched.slice(0,100);
 list.append(elem('p','匹配 '+matched.length+' 条；预览和导出最近 '+archiveExportRows.length+' 条。仅历史，不表示当前运行状态。','muted'));
 for(const r of archiveExportRows){
  const details=archiveSources[r.source]+' · '+(receiptNames[r.actor]||'观察服务')+(r.from&&r.to?' · '+(receiptNames[r.from]||'工具')+' → '+(receiptNames[r.to]||'工具'):'')+(r.task_key?' · 任务 '+anon(r.task_key):'')+(r.session_key?' · 会话 '+anon(r.session_key):'')+(r.project_key?' · 工作区 '+anon(r.project_key):'')+(r.expected_abi!==null&&r.actual_abi!==null?' · 需要 ABI '+r.expected_abi+'，实际 '+r.actual_abi:'');const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',new Date(r.time_ms).toLocaleString('zh-CN'),'log-time'),elem('strong',archiveRecordLabel(r)+(r.repeat>1?' ×'+r.repeat:'')),elem('span',details,'muted'));list.append(row);
 }$('archiveExport').disabled=archiveExportRows.length===0;
}
async function refreshArchive(){
 try{const epoch=monitorScopeEpoch;const revision=monitorScopeRevision;const r=await fetch('/api/history',{headers:{'X-Graph-Token':token},cache:'no-store'});if(!r.ok)throw Error();const next=await r.json();if(epoch!==monitorScopeEpoch||revision!==monitorScopeRevision)return;archivePreview=next;showArchive();$('archiveMessage').textContent=archivePreview.retention==='local_opt_in'?'本地保留启用后的新历史；保留期按服务运行时清理，最多 3000 条。停止保留不会删除已有文件。':'当前匿名内存记录；未读取或写入历史文件。';}
 catch{archivePreview=null;showArchive();$('archiveMessage').textContent='历史暂不可用，实时观察仍可继续。';}
}
async function archiveAction(route){
 if(archiveBusy||monitorScopeBusy||monitorDisconnected)return;const epoch=monitorScopeEpoch;archiveBusy=true;syncArchiveStatus();
 try{const r=await fetch(route,{method:'POST',headers:{'X-Graph-Token':token,...(monitorScopeRevision!==null?{'X-Monitor-Scope-Revision':String(monitorScopeRevision)}:{})}});if(!r.ok)throw Error();if(epoch!==monitorScopeEpoch)return;if(route.endsWith('/clear')){$('archiveMessage').textContent='已清空本地匿名历史，不会重新保存清空前的事件。';const next=await r.json();if(epoch!==monitorScopeEpoch)return;archivePreview=next;showArchive();}else{const state=await r.json();if(epoch!==monitorScopeEpoch)return;if(current)current.history_retention=state;await refreshArchive();}}
 catch{$('archiveMessage').textContent='操作未成功；未确认修改历史，实时观察不受影响。';}
 finally{archiveBusy=false;syncArchiveStatus();}
}
$('archiveEnable').addEventListener('click',()=>{const days=$('archiveDays').value;if(['1','7','30'].includes(days)&&confirm('允许本机从现在起保留新匿名任务、回执和诊断事件 '+days+' 天？不保存文本、路径或密钥。'))archiveAction('/api/history/enable/'+days);});
$('archiveDisable').addEventListener('click',()=>archiveAction('/api/history/disable'));
$('archiveClear').addEventListener('click',()=>{if(confirm('清空本程序的全部本地匿名历史？不会删除 CLI 日志或会话。'))archiveAction('/api/history/clear');});
$('archiveRefresh').addEventListener('click',refreshArchive);
$('archiveSource').addEventListener('change',showArchive);
$('archiveExport').addEventListener('click',()=>{if(!archiveExportRows.length)return;const data={retention:archivePreview?.retention,historical_only:true,records:archiveExportRows.map(({record_key,task_key,session_key,project_key,...r})=>({...r,task:task_key?.slice(0,8)??null,session:session_key?.slice(0,8)??null,project:project_key?.slice(0,8)??null}))},blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);const a=elem('a');a.href=url;a.download='CLI-Graph-anonymous-history.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});
let activePage='overview',savedOverviewScroll=0;
function activatePage(page,{focus=true,scroll=true}={}){
 const target=$('page-'+page);if(!target||!target.matches('[data-workbench-page]'))return;
 if(activePage!==page){
  if(activePage==='overview')savedOverviewScroll=$('graphScroll').scrollLeft;
  activePage=page;
  for(const panel of document.querySelectorAll('[data-workbench-page]'))panel.hidden=panel!==target;
  for(const button of document.querySelectorAll('[data-page]')){if(button.dataset.page===page)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
  if(scroll)window.scrollTo({top:0,behavior:'auto'});
 }
 if(focus)target.querySelector('h1')?.focus({preventScroll:true});
 if(page==='overview'&&current)requestAnimationFrame(()=>{renderGraph();renderDetail();$('graphScroll').scrollLeft=savedOverviewScroll;});
 if(current?.mode==='live_macos'){
  if(page==='tasks')renderTasks();
  if(page==='sessions')renderSessions();
 }
 if(page==='sessions'&&current)renderUsageDetails(current.usage_summary);
}
for(const button of document.querySelectorAll('[data-page],[data-jump]'))button.addEventListener('click',()=>{
 if(button.closest('#macUsage'))$('macActivity').open=true;
 activatePage(button.dataset.page||button.dataset.jump);
});
document.querySelector('.brand')?.addEventListener('click',e=>{e.preventDefault();activatePage('overview');});
let frozenProcesses=null,macRowsKey='',macGeneration;
// Keep the native buttons and their keyboard focus order. On desktop Macs
// put them in the header, away from the window edge and sticky rail.
const pageNavigation=document.querySelector('.side-navigation');
const activityRail=document.querySelector('.activity-rail');
function positionNavigation(){
 const useHeader=current?.mode==='live_macos';
 if(useHeader===activityRail.hidden)return;
 if(useHeader)document.querySelector('.nav-inner .top-right').before(pageNavigation);
 else activityRail.append(pageNavigation);
 activityRail.hidden=useHeader;
 document.querySelector('.workbench').classList.toggle('header-navigation',useHeader);
}
for(const badge of document.querySelectorAll('summary .layout-badge')){
 const details=badge.closest('details');
 if(!details)continue;
 const update=()=>{badge.textContent=details.open?'点击收起':'点击展开';};
 details.addEventListener('toggle',update);
 update();
}
let resourceSample=null;
const resourceLevel={normal:'平稳',partial:'部分可见',high:'偏高',critical:'严重'};
function renderResources(){
 const mac=current?.mode==='live_macos',paused=current?.monitor_control?.paused;
 const panel=$('macResources'),s=mac&&!paused&&!monitorDisconnected?current.mac_resources:null;
 panel.hidden=!mac;
 const state=$('resourceLevel');
 if(!s){
  resourceSample=null;
  state.textContent=paused?'已暂停':monitorDisconnected?'连接中断':'等待采样';
  panel.dataset.level='unknown';
  $('resourceBody').hidden=true;
  $('resourcePrompt').value='';$('resourceCopyState').textContent='';
  $('resourceProcesses').replaceChildren();
  return;
 }
 if(s.at===resourceSample)return;
 resourceSample=s.at;
 $('resourceBody').hidden=false;
 panel.dataset.level=s.level;state.textContent=resourceLevel[s.level];
 const bytes=n=>n==null?'未知':n>=2**30?(n/2**30).toFixed(1)+' GiB':n===0?'0 MiB':n<2**20?'<1 MiB':Math.round(n/2**20)+' MiB';
 $('resourceCPU').textContent=s.cpu==null?'—':s.cpu+'%';
 $('resourceRAM').textContent=({1:'正常',2:'警告',4:'严重'})[s.memory]??'未知';
 $('resourceThermal').textContent=['正常','温热','偏高','严重'][s.thermal]??'未知';
 $('resourceSwap').textContent=bytes(s.swap);
 $('resourceOut').textContent=s.swapped==null?'等待换出采样':s.seconds+' 秒内换出 '+bytes(s.swapped);
 $('resourceSize').textContent='物理内存 '+bytes(s.ram);
 $('resourceRSS').textContent=s.targets?bytes(s.rss):'—';
 $('resourceCount').textContent='已读 '+s.observed+' / '+s.targets+' 个进程';
 const trend=$('resourceTrend');
 trend.replaceChildren(...s.trend.map((v,i)=>svgElement('rect',{
  x:(31-s.trend.length+i)*3.2,y:100-(v??0),width:2.5,height:v??0,rx:1
 })));
 const tips=$('resourceAdvice'),key=s.advice.join('\n');
 if(tips.dataset.key!==key){
  tips.replaceChildren(...s.advice.map(t=>elem('li',t)));tips.dataset.key=key;
 }
 const prompt=$('resourcePrompt');
 if(prompt.value!==s.prompt){prompt.value=s.prompt;$('resourceCopyState').textContent='';}
 const processes=$('resourceProcesses');
 processes.replaceChildren(...s.processes.map(p=>{
  const row=elem('tr');
  for(const text of [String(p.pid),p.cpu==null?'—':p.cpu+'%',bytes(p.rss)])row.append(elem('td',text));
  return row;
 }));
 $('resourceTable').hidden=!s.processes.length;
}
$('copyResourcePrompt').addEventListener('click',async()=>{
 const field=$('resourcePrompt'),status=$('resourceCopyState'),text=field.value;
 if(!text)return;
 try{
  await navigator.clipboard.writeText(text);
  if(field.value===text)status.textContent='已复制，可粘贴到当前 Agent 会话。';
 }catch{
  if(field.value!==text)return;
  $('resourcePreview').open=true;field.focus();field.select();
  status.textContent='已选中提示词，按 ⌘C 复制。';
 }
});
let insightKey='';
window.addEventListener('mac-navigate',event=>{
 const page=['overview','tasks','sessions','tools','diagnostics','sessions','tasks','sessions'][event.detail];
 if(!page||!Number.isInteger(event.detail))return;
 activatePage(page);
 if(event.detail===7&&!$('macResources').hidden){
  $('macResources').focus({preventScroll:true});
  $('macResources').scrollIntoView({block:'nearest'});
 }
 if(event.detail===6&&!$('macConflicts').hidden){
  $('macConflicts').focus({preventScroll:true});
  $('macConflicts').scrollIntoView({block:'nearest'});
 }
 if(event.detail===5&&!$('macInsights').hidden){
  $('macInsights').focus({preventScroll:true});
  $('macInsights').scrollIntoView({block:'nearest'});
  if(current?.mac_efficiency?.rows.length)$('insightDetails').open=true;
 }
});
let conflictKey='';
function renderConflicts(mac,detailed,paused,overlap,partial){
 const key=JSON.stringify([mac,detailed,paused,monitorDisconnected,overlap,partial]);
 if(conflictKey===key)return;
 conflictKey=key;
 const panel=$('macConflicts'),state=$('conflictState'),list=$('conflictRows');
 const nav=document.querySelector('[data-page="tasks"]'),count=overlap?.count??0;
 panel.hidden=!mac;
 panel.classList.toggle('has-conflicts',count>0);
 nav.classList.toggle('has-warning',count>0);
 nav.title=count?'任务 · '+count+' 个文件存在写入重叠':'任务';
 nav.setAttribute('aria-label',nav.title);
 list.replaceChildren();
 if(!overlap){
  state.textContent=!mac?'':monitorDisconnected?'连接中断，已停止提醒。':paused?'监控已暂停。':!detailed?
   '点击「启用任务与用量」并选择 Codex，即可检查多个会话是否修改相同文件。':'等待会话采样…';
  return;
 }
 const summary=overlap.writers+' 个写入会话 · '+overlap.files+' 个文件';
 state.textContent=summary+' · '+(count?count+' 个文件存在重叠，请核对修改':overlap.files?'未观察到同路径写入':'未观察到可核实的补丁')+
  (partial?' · 记录不完整':'')+(count>20?' · 展示最近 20 个':'');
 for(const {file,edits} of overlap.conflicts){
  const row=elem('div',undefined,'conflict-row');
  row.append(elem('strong','文件 #'+file),elem('span',edits.map(e=>'#'+e.session+' · '+humanTime(e.at)).join('  /  ')));
  list.append(row);
 }
}
function renderInsights(mac){
 const panel=$('macInsights'),nav=document.querySelector('[data-page="sessions"]');
 const paused=current.monitor_control?.paused,detailed=current.monitor_mode?.mode==='detailed';
 const data=mac&&detailed&&!paused&&!monitorDisconnected?current.mac_efficiency:null;
 renderConflicts(mac,detailed,paused,data?.overlap,data?.partial);
 const key=JSON.stringify([mac,detailed,paused,monitorDisconnected,data?.partial,data?.rows]);
 if(insightKey===key)return;
 insightKey=key;
 panel.hidden=!mac;
 $('macPrivacy').hidden=!mac;
 nav.classList.toggle('has-warning',!!data?.warnings);
 nav.title=data?.warnings?'用量 · '+data.warnings+' 个会话疑似循环':'用量';
 const grid=$('insightStats'),list=$('insightRows'),alert=$('insightWarning'),state=$('insightState');
 grid.replaceChildren();list.replaceChildren();alert.replaceChildren();
 const rows=data?.rows??[];
 alert.hidden=!data?.warnings;
 grid.hidden=$('insightDetails').hidden=!rows.length;
 if(!rows.length){
  $('insightDetails').open=false;
  state.textContent=!mac?'':monitorDisconnected?'连接中断，已停止提醒':paused?'监控已暂停':!detailed?'启用任务与用量后，在这里查看完成耗时、失败次数与重复重试。':!data?'等待采样，暂不判断是否出现循环。':'未找到可分析的 Codex 会话。';
  return;
 }
 const sum=k=>rows.reduce((n,r)=>n+r[k],0);
 const duration=ms=>ms<1000?'不足 1 秒':ms<60000?Math.floor(ms/1000)+' 秒':Math.floor(ms/60000)+' 分 '+Math.floor(ms/1000%60)+' 秒';
 const completed=sum('completed'),commands=sum('commands');
 state.textContent=rows.length+' 个匿名会话 · '+(data.partial?'部分记录超出读取范围':'仅统计已读取的记录');
 for(const [label,value] of [
  ['已完成 / 已开始',completed+' / '+sum('started')],
  ['完成平均耗时',completed?duration(sum('duration_ms')/completed):'—'],
  ['非零退出 / 已配对命令',commands?sum('errors')+' / '+commands:'—'],
  ['疑似循环 · 历史次数',commands?String(sum('episodes')):'—']
 ]){
  const card=elem('div');
  card.append(elem('small',label),elem('strong',value));grid.append(card);
 }
 if(data.warnings){
  alert.append(elem('strong',data.warnings+' 个会话出现连续失败'));
  for(const row of rows.filter(r=>r.warning)){
   const e=row.latest;
   alert.append(elem('div','#'+row.session+' · '+duration(e.span_ms)+'内相同命令连续失败 '+e.count+' 次，退出码 '+e.code+'。请检查终端中的错误。'));
  }
 }
 for(const r of [...rows].sort((a,b)=>Number(b.warning)-Number(a.warning)||b.episodes-a.episodes)){
  const tr=elem('tr');
  for(const text of ['#'+r.session,r.completed+' / '+r.started,r.failed+' / '+r.interrupted,
    r.commands?r.errors+' / '+r.commands:'—',number(r.tokens),r.latest?(r.warning?'需留意':'历史')+' · '+humanTime(r.latest.at)+' · '+r.latest.count+' 次 / 码 '+r.latest.code:r.commands?'未发现':'—']){
   tr.append(elem('td',text));
  }
  list.append(tr);
 }
}
function renderMacActivity(){
 positionNavigation();
 const mac=current?.mode==='live_macos';
 renderInsights(mac);
 if(mac){
  const detailed=current.monitor_mode?.mode==='detailed';
  $('macUsageText').textContent=detailed?
   '按最近 14 个日期目录内最新的 24 个 Codex 文件统计，每个文件最多读取末尾 2 MiB。仅累计已识别的单次输入和输出，不代表账单或剩余额度。':
   '基础模式未读取会话。点击「启用任务与用量」，选择 Codex 并同意后即可查看本机记录。';
  if(current.consumer?.enabled&&$('consumerTools').parentElement!==$('macTools'))$('macTools').append($('consumerTools'));
 }
 for(const id of ['macActivity','macUsage','macTools'])$(id).hidden=!mac;
 if(!mac||macGeneration!==current.monitor_control?.generation){
  macGeneration=current?.monitor_control?.generation;frozenProcesses=null;macRowsKey='';
  $('macRows').replaceChildren();
 }
 if(!mac)return;
 const rows=frozenProcesses||[...nodesById.values()];
 $('macFreeze').disabled=!rows.length;
 $('macFreeze').textContent=frozenProcesses?'返回实时进程':'冻结进程记录';
 const filter=$('macFilter').value;
 const shown=rows.filter(n=>filter==='all'||filter===n.status).sort((a,b)=>b.first_seen_ms-a.first_seen_ms);
 const key=JSON.stringify(shown.map(n=>[n.id,n.status,n.exit_observed_ms]));
 if(key===macRowsKey)return;
 macRowsKey=key;
 const holder=$('macRows');holder.replaceChildren();
 if(!shown.length)holder.append(elem('p','没有符合当前条件的进程。','muted'));
 for(const n of shown){
  const row=elem('div',undefined,'source');
  row.append(elem('strong','PID '+n.process.pid),elem('span','首次发现 '+humanTime(n.first_seen_ms)),
   elem('span',n.exit_observed_ms?'确认退出 '+humanTime(n.exit_observed_ms):label(n.status)));
  holder.append(row);
 }
}
$('macFreeze').onclick=()=>{frozenProcesses=frozenProcesses?null:[...nodesById.values()];renderMacActivity();};
$('macFilter').onchange=renderMacActivity;
function renderSidebarTools(){
 const holder=$('sidebarTools'),catalog=Array.isArray(current?.module_catalog)?current.module_catalog:null;
 holder.replaceChildren();
 const processNodes=[...nodesById.values()].filter(n=>n.status==='observed');
 const ids=catalog?catalog.filter(m=>Object.hasOwn(names,m.id)).map(m=>m.id):[...new Set(processNodes.map(n=>n.harness).filter(id=>Object.hasOwn(names,id)))];
 if(!ids.length){holder.append(elem('p','暂无可显示工具','muted'));return;}
 for(const id of ids){
  const mod=catalog?.find(m=>m.id===id),count=processNodes.filter(n=>n.harness===id).length;
  const unavailable=mod&&mod.enabled!==true;
  const row=elem('div',undefined,'tool-summary'+(unavailable||count===0?' inactive':''));row.append(elem('i',undefined,id),elem('strong',names[id]),elem('small',unavailable?'未启用':count?count+' 进程':'未检测'));
  holder.append(row);
 }
}
function renderRecentActivity(){
 const holder=$('recentActivity');holder.replaceChildren();
 const events=[];
 const task=current?.task_observation;if(Array.isArray(task?.timeline))for(const e of task.timeline.slice(-120)){
  if(!Object.hasOwn(names,e.harness)||!Object.hasOwn(taskEventNames,e.kind)||!Number.isSafeInteger(e.occurred_at_ms))continue;
  events.push({at:e.occurred_at_ms,label:names[e.harness]+' · '+taskEventNames[e.kind],source:'CLI 记录'});
 }
 const receipts=current?.task_receipts;if(Array.isArray(receipts?.events))for(const e of receipts.events.slice(-120)){
  if(!Object.hasOwn(receiptNames,e.actor)||!Object.hasOwn(receiptKinds,e.kind)||!Number.isSafeInteger(e.received_at_ms))continue;
  events.push({at:e.received_at_ms,label:receiptNames[e.actor]+' · '+receiptKinds[e.kind],source:'编排器回执'});
 }
 if(!events.length){holder.append(elem('p','暂无可核实的任务活动。进程在线不代表正在执行任务。','muted'));return;}
 if(current.mode==='replay_capture'||current?.monitor_control?.paused===true)holder.append(elem('p','回放或暂停期间保留的记录，不表示实时活动。','muted'));
 for(const e of events.sort((a,b)=>b.at-a.at).slice(0,6)){
  const row=elem('div',undefined,'activity-event');row.append(elem('time',humanTime(e.at),'log-time'),elem('strong',e.label),elem('span',e.source,'activity-source'));holder.append(row);
 }
}
// Consumer mode is explicit at launch. Professional mode and all pre-existing
// views/permissions are untouched. Missing tools are not fabricated graph nodes.
let consumerBusy=false,consumerKey='',consumerWelcomeShown=false,consumerLocalMessage='',consumerStarting=false,consumerGuidance=null,consumerGuidanceKey='';
const consumerErrors={PACKAGE_INTEGRITY_MISMATCH:'文件校验不符，已停止安装；不会覆盖已有文件。',OFFICIAL_DOWNLOAD_FAILED:'官方安装包下载失败，请检查网络后重试。',PACKAGE_TOO_LARGE:'安装包超出安全容量上限，请使用官网安装。',ISOLATED_NPM_INSTALL_FAILED:'官方依赖解析失败，现有 CLI 不受影响，请检查网络或官方说明。',ISOLATED_NPM_CI_FAILED:'依赖安装未完成，未修改全局环境。',INSTALL_INVENTORY_CAPACITY:'安装体积或文件数超出当前安全上限，请使用官方安装方式。',NPM_DEPENDENCY_GATES_REQUIRED:'本地 npm 不支持必要的安全安装限制，请使用官方说明。',UNTRUSTED_NPM_LOCK_ENTRY:'依赖校验未通过，已停止安装。',SETUP_WORKER_FAILED:'安装后台任务异常结束，未确认成功。',INSTALLED_RUNTIME_MISMATCH:'本地安装记录与运行环境不匹配，请查看官方帮助。',VERSION_CHECK_REQUIRES_OFFICIAL_MANUAL_ENTRYPOINT:'此版本需要官方手动启动方式，自动版本检查不可用。',SETUP_UNAVAILABLE:'暂时无法连接官方安装服务，可打开官方帮助。',OFFICIAL_METADATA_UNAVAILABLE:'暂时无法获取官方版本，请检查网络。',OFFICIAL_METADATA_CHANGED:'官方版本内容发生变化，请重新检查。',CLI_DEPENDENCY_PREFLIGHT_FAILED:'当前运行环境不兼容，请查看官方安装说明。',INSUFFICIENT_OR_UNVERIFIED_DISK_SPACE:'磁盘空间不足或无法确认，请先留出至少 2 GB。',NPM11_RUNTIME_REQUIRED:'当前运行环境不支持一键安装，请使用官方安装方式。',PRE_RELEASE_REQUIRES_MANUAL_SELECTION:'目前没有稳定版可自动选择，请查看官方安装说明。',CLI_ALREADY_FOUND:'已检测到该工具的启动器，无需重复安装。',CLI_VERSION_ALREADY_INSTALLED:'此版本已存在，请使用已安装的工具。',OPTIONAL_MODULE_NOT_AVAILABLE:'当前包中没有这个可信观测模块，可先查看工具帮助。',SETUP_PLAN_EXPIRED_OR_INVALID:'安装确认已过期，请重新检查版本。',OPEN_DIRECTORY_FAILED:'未能打开文件夹，请在工具页查看说明。'};
Object.assign(consumerErrors,{UNSAFE_LOCAL_RUNTIME:'独立安装目录未通过安全检查。已有工具不受影响，请查看官方帮助。',SETUP_BUSY_OR_NOT_STARTED:'请先开始观察，或等待当前安装/检查结束。',SETUP_BUSY_OR_UNAVAILABLE:'当前操作暂不可用，其他工具仍可使用。',LOCAL_INSTALL_NOT_FOUND:'独立安装记录不存在或无法验证；请重新检查工具状态。',OPEN_DIRECTORY_UNSUPPORTED:'当前系统没有可用的文件夹打开方式，请使用官方帮助。'});
const consumerError=code=>consumerErrors[code]||'操作没有完成。现有工具和系统配置未被修改，请查看官方安装帮助。';
const recheckInstallErrors=new Set(['OFFICIAL_DOWNLOAD_FAILED','ISOLATED_NPM_INSTALL_FAILED','ISOLATED_NPM_CI_FAILED','SETUP_WORKER_FAILED','SETUP_UNAVAILABLE','OFFICIAL_METADATA_UNAVAILABLE','OFFICIAL_METADATA_CHANGED','CLI_DEPENDENCY_PREFLIGHT_FAILED','INSUFFICIENT_OR_UNVERIFIED_DISK_SPACE','SETUP_PLAN_EXPIRED_OR_INVALID']);
function compatibilityAdvice(a){
 const notes=[];const node=typeof a?.node_version==='string'&&/^v?\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(a.node_version)?a.node_version:null;
 const range=typeof a?.engine_range==='string'&&/^[0-9v. <>=~^|*xX-]{1,64}$/.test(a.engine_range)?a.engine_range:null;
 if(a?.engine_ok!==true)notes.push(a?.engine_ok===false?'Node 版本不符合该 CLI 要求'+(node?'（当前 '+node+(range?'，需要 '+range:'')+'）':'')+'。请查看官方兼容版本，不要修改整台电脑的 Node。':'尚未确认 Node 兼容性。');
 if(a?.os_ok!==true)notes.push(a?.os_ok===false?'此官方版本不支持当前操作系统。':'尚未确认操作系统兼容性。');
 if(a?.arch_ok!==true)notes.push(a?.arch_ok===false?'此官方版本不支持当前处理器架构。':'尚未确认处理器架构。');
 if(a?.disk_ok!==true)notes.push('磁盘空间不足或无法确认，请先留出至少 2 GB。');
 return '暂不能自动安装。'+(notes.join('')||'未通过安装前检查。')+'没有开始下载或修改现有工具。';
}
function renderInstallGuidance(c,job,busy){
 let row=$('consumerHelpActions');if(!row){row=elem('div',undefined,'consumer-help-actions');row.id='consumerHelpActions';row.hidden=true;row.setAttribute('role','group');row.setAttribute('aria-label','安装问题的下一步');$('consumerSetupStatus').after(row);}
 let g=c.started?consumerGuidance:null;
 if(!g&&c.started&&job&&!job.running&&job.error&&Object.hasOwn(names,job.id))g={id:job.id,recheck:recheckInstallErrors.has(job.error)&&!job.observation_note,action:'install'};
 if(!g||!Object.hasOwn(names,g.id)){consumerGuidanceKey='';row.hidden=true;row.replaceChildren();return;}
 const key=JSON.stringify([g,busy]);if(key===consumerGuidanceKey)return;consumerGuidanceKey=key;row.hidden=false;row.replaceChildren();
 if(g.recheck){const b=elem('button',g.action==='verify'?'重新检查版本':'重新检查','consumer-recheck');b.type='button';b.disabled=busy;b.addEventListener('click',()=>consumerAction(g.action||'install',g.id,g.version));row.append(b);}
 const url=officialCliLinks[g.id];if(url){const a=elem('a','官方安装帮助','consumer-help');a.href=url;a.target='_blank';a.rel='noopener noreferrer';row.append(a);}
 if(!row.children.length)row.hidden=true;
}
const consumerState={preparing:'准备安装',checking:'核对官方安装包与运行环境',downloading:'下载官方安装包',installing:'正在独立安装（可能需要几分钟）',verifying:'检查本地 CLI 版本',installed_not_executed:'安装完成 · 尚未启动 CLI',version_verified_no_model:'版本检查通过 · 未调用模型',version_not_verified_manual_setup_required:'安装文件存在，但版本检查未通过，请查看官方说明',failed:'安装或检查失败'};
async function consumerPost(route){
 const response=await fetch('/api/consumer/'+route,{method:'POST',headers:{'X-Graph-Token':token}}),doc=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(doc.error||'SETUP_UNAVAILABLE');return doc;
}
async function consumerAction(action,id,version){
 if(consumerBusy)return;consumerBusy=true;consumerLocalMessage='';consumerGuidance=null;consumerKey='';renderConsumer();
 try{
  if(action==='install'){
   consumerLocalMessage='正在获取官方推荐版本…';renderConsumer();
   const plan=await consumerPost('prepare/'+id);
   if(!plan.compatible||!plan.key){consumerLocalMessage=compatibilityAdvice(plan.assessment);consumerGuidance={id,action:'install',recheck:true};return;}
   if(!confirm('安装 '+plan.package+' '+plan.version+(plan.release_channel==='prerelease'?'（官方预发行版）':'')+'？\n\n只从官方 npm 下载并安装到 CLI Graph 的独立目录，不修改系统 Node、PATH 或已有 CLI；如有可信本地观测模块，同时启用进程观察。不自动登录、启动或调用模型。')){consumerLocalMessage='已取消安装。没有进行下载。';return;}
   await consumerPost('install/'+plan.key);consumerLocalMessage='安装已开始，请等待完成。';
  }else if(action==='enable'){
   if(!confirm('启用 '+(names[id]||id)+' 本地进程观察？只安装/启用已校验的轻量观测模块，不读取私有会话。'))return;
   await consumerPost('enable/'+id);consumerLocalMessage='已启用该工具的进程观察。';
  }else if(action==='verify'){
   if(!confirm('在独立临时环境中运行该 CLI 的 --version 检查？不会调用模型。'))return;
   await consumerPost('verify/'+id+'/'+encodeURIComponent(version));consumerLocalMessage='版本检查已开始。';
  }else if(action==='open'){
   await consumerPost('open/'+id+'/'+encodeURIComponent(version));consumerLocalMessage='已请求打开安装文件夹。Windows 双击 Start-CLI.cmd 即可手动启动；不会自动发送任务。';
  }
 }catch(e){consumerLocalMessage=consumerError(e.message);consumerGuidance={id,action,version,recheck:(action==='install'&&recheckInstallErrors.has(e.message))||(action==='verify'&&typeof version==='string')};}
 finally{consumerBusy=false;consumerKey='';renderConsumer();}
}
function renderConsumer(){
 const c=current?.consumer,box=$('consumerTools'),welcome=$('consumerWelcome');
 if(!c?.enabled){box.hidden=true;document.body.classList.remove('consumer-welcome-open');if(welcome.open)welcome.close();return;}
 box.hidden=false;document.body.classList.toggle('consumer-welcome-open',!c.started||consumerStarting);
 if(!c.started&&!consumerWelcomeShown){consumerWelcomeShown=true;welcome.showModal();}
 if(c.started&&welcome.open&&!consumerStarting)welcome.close();
 const job=c.job,jobBusy=!!job&&job.running===true,busy=consumerBusy||c.preparing||jobBusy;const absent=(c.entries||[]).filter(e=>e.launcher_status!=='launcher_found_version_unverified'&&!e.installed?.length).length;$('consumerToolsToggle').textContent='＋ 接入工具'+(absent?' · '+absent:'');
 if(job&&!job.running&&consumerLocalMessage.includes('已开始'))consumerLocalMessage='';
 const status=consumerLocalMessage||(!c.started?'开始使用后可选择工具。':'');
 $('consumerSetupStatus').textContent=status+(job?' '+(names[job.id]||job.id)+' '+job.version+' · '+(consumerState[job.state]||'状态未知')+(job.error?'。'+consumerError(job.error):'')+(job.observation_note?'。CLI 安装记录已保存；观测模块需另行启用。':''):'');
 renderInstallGuidance(c,job,busy);
 const key=JSON.stringify([c.entries,current.module_catalog,current.monitor_mode?.choices,busy,c.started,c.installation_mode,job?.id,job?.state]);
 if(key===consumerKey)return;consumerKey=key;
 const holder=$('consumerToolCards'),expanded=new Set([...holder.querySelectorAll('.consumer-tool-detail[open]')].map(n=>n.dataset.cli));holder.replaceChildren();
 for(const item of c.entries||[]){
  const id=item.id;if(!Object.hasOwn(names,id))continue;
  const enabled=current.module_catalog?.find(m=>m.id===id)?.enabled??current.monitor_mode?.choices?.find(m=>m.id===id)?.process_enabled??(id==='codex'),found=item.launcher_status==='launcher_found_version_unverified',installed=item.installed?.[0];
  const card=elem('div',undefined,'consumer-tool-card'+(found||installed?' available':' missing'));
  const main=elem('div',undefined,'consumer-tool-main'),title=elem('div',undefined,'consumer-tool-title');title.append(elem('i',undefined,'tool-indicator '+id),elem('strong',names[id]));main.append(title);
  const short=elem('span',found?'已检测 · 未核实版本':installed?'本地安装':'未检测','consumer-tool-state');main.append(short);if((found||installed)&&!enabled&&item.module==='not_available_or_unsafe')short.textContent+=' · 观察不可用';card.append(main);
  const actions=elem('div',undefined,'consumer-tool-actions');
  const detail=elem('details',undefined,'consumer-tool-detail disclosure');detail.dataset.cli=id;detail.open=expanded.has(id);detail.append(elem('summary','详情'));
  const info=elem('div',undefined,'consumer-tool-info');info.append(elem('small',found?'检测到启动器 · 版本未核实':installed?'本地安装 '+installed.version:'未检测到可用启动器，不代表未安装。刚安装的工具可能需要重新打开 CLI Graph 才能找到；也可查看官方帮助。','muted'),elem('small',enabled?'进程观察已开启':'进程观察未开启','muted'));
  function add(label,action,version=null,primary=false){const b=elem('button',label,primary?'consumer-install-button':undefined);b.type='button';b.disabled=busy||!c.started;b.addEventListener('click',()=>consumerAction(action,id,version));actions.append(b);}
  if(!found&&!installed){
   if(c.installation_mode==='official_help_only'){const a=elem('a','官方安装','button-link consumer-install-button');a.href=officialCliLinks[id];a.target='_blank';a.rel='noopener noreferrer';actions.append(a);info.append(elem('small','此便携版未内置 npm；请通过官方说明安装，随后返回重新检测。','muted'));}
   else add('安装 CLI','install',null,true);
  }
  if(installed){add('检查版本','verify',installed.version);add('打开文件夹','open',installed.version);if(!installed.launcher)info.append(elem('small','此安装没有自动启动入口，可查看官方帮助','muted'));}
  if(!enabled&&['bundled_available','installed_disabled'].includes(item.module))add('启用观察','enable');
  if(!enabled&&item.module==='not_available_or_unsafe')info.append(elem('small','此版本未包含独立观测模块','muted'));
  const url=officialCliLinks[id];if(url){const a=elem('a','官方帮助','consumer-help');a.href=url;a.target='_blank';a.rel='noopener noreferrer';info.append(a);}
  detail.append(info);if(actions.children.length)card.append(actions);card.append(detail);holder.append(card);
 }
}
$('consumerWelcome').addEventListener('cancel',e=>e.preventDefault());
$('consumerStart').addEventListener('click',async()=>{
 const b=$('consumerStart'),welcome=$('consumerWelcome'),animation=$('consumerLaunchAnimation');if(consumerStarting)return;
 consumerStarting=true;b.disabled=true;$('consumerWelcomeStatus').textContent='正在检查本机工具…';
 try{
  const setup=await consumerPost('start');if(current)current.consumer=setup;
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&welcome.open){
   animation.hidden=false;welcome.classList.add('launching');
   await new Promise(resolve=>setTimeout(resolve,1400));
  }
  consumerStarting=false;animation.hidden=true;welcome.classList.remove('launching');if(welcome.open)welcome.close();consumerKey='';renderConsumer();$('workbenchMain').focus({preventScroll:true});
 }catch(e){consumerStarting=false;animation.hidden=true;welcome.classList.remove('launching');$('consumerWelcomeStatus').textContent=consumerError(e.message);b.disabled=false;renderConsumer();}
});
$('consumerToolsToggle').addEventListener('click',()=>{const cards=$('consumerToolCards'),b=$('consumerToolsToggle');cards.hidden=!cards.hidden;b.setAttribute('aria-expanded',String(!cards.hidden));});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||$('consumerWelcome').open||$('page-overview').hidden)return;
 const cards=$('consumerToolCards');
 if(!$('consumerTools').hidden&&!cards.hidden){$('consumerToolsToggle').click();$('consumerToolsToggle').focus();e.preventDefault();return;}
 for(const id of ['graphViewDetails','metricDetails','graphLegendDetails','inspectorDetails']){const d=$(id);if(d.open){d.open=false;if(id==='inspectorDetails')$('graphScroll').focus({preventScroll:true});else d.querySelector('summary').focus();e.preventDefault();return;}}
});
$('inspectorDetails').addEventListener('toggle',()=>{if(!$('inspectorDetails').open&&selected){selected=null;renderGraph();renderDetail();$('graphScroll').focus({preventScroll:true});}});
let monitorDisconnected=false,monitorScopeBusy=false,monitorScopeKey='',monitorScopeEpoch=0,monitorScopeRevision=null;
const scopeStateLabels={disabled:'组件未启用',available:'会话组件已验证',not_packaged:'当前包不含会话组件',not_installed:'会话组件未安装',incompatible_platform:'当前平台不支持该组件',corrupt_or_unsafe:'组件校验失败，未执行'};
const scopeErrors={MONITOR_NOT_READY:'请先开始使用，等待其他安装操作结束。',SESSION_SELECTION_UNAVAILABLE:'所选组件尚未启用或校验未通过，请检查列表。',SESSION_CONSENT_REQUIRED:'请先选择工具并同意本地会话读取。',SESSION_COMPANION_UNAVAILABLE:'没有可验证的本地会话包。请检查发行包是否完整。',SESSION_COMPANION_VERIFICATION_FAILED:'本地会话组件校验或安装失败；没有启动组件。',MONITOR_SCOPE_STOP_FAILED:'未能确认旧采集器已停止。请重新启动本程序；未启用新范围。',MONITOR_SCOPE_UNAVAILABLE:'范围切换未完成，请重新检查组件。',MONITOR_SCOPE_START_FAILED:'新采集器启动失败，已回到暂停的基础监控。可恢复监控重试。'};
const scopeError=code=>scopeErrors[code]||consumerErrors[code]||'操作未完成，请检查连接或诊断日志。';
function clearScopeMemory(){
 for(const id of ['sessionList','taskList','taskTimeline','sessionLineage'])$(id).replaceChildren();
 frozenTasks=null;selectedTask=null;selectedReceipt=null;selected=null;
 syncProjectOptions(null);
 archivePreview=null;archiveExportRows=[];showArchive();closeNotice();notificationGate?.setEnabled(false);$('notifyToggle').textContent='本机通知：关闭';$('notifyQuiet').disabled=true;$('notifyStatus').textContent='监控范围已切换，请按需重新开启通知。';
 $('projectFilter').value='all';$('taskStateFilter').value='all';
 for(const id of ['diagProject','diagTask','notifyProject','notifyTask'])$(id).value='all';
 $('archiveMessage').textContent='范围已切换。匿名历史未自动保留，已保存文件没有删除。';
}
function selectedScopeIds(){return [...document.querySelectorAll('#monitorModeChoices input:checked:not(:disabled)')].map(x=>x.value);}
function updateScopeButtons(){
 const m=current?.monitor_mode,blocked=monitorDisconnected||monitorScopeBusy||monitorBusy||archiveBusy||consumerBusy||current?.consumer?.preparing||current?.consumer?.job?.running||current?.consumer?.started!==true;
 $('monitorModeBasic').disabled=monitorDisconnected||monitorScopeBusy||monitorBusy||current?.consumer?.started!==true||m?.mode!=='detailed';
 $('monitorModeDetailed').disabled=blocked||!$('monitorModeConsent').checked||selectedScopeIds().length===0;
 $('monitorModeClose').disabled=monitorScopeBusy;
 for(const b of document.querySelectorAll('#monitorModeChoices button'))b.disabled=blocked;
 for(const b of document.querySelectorAll('.monitor-mode-open'))b.disabled=monitorDisconnected||monitorScopeBusy||monitorBusy||current?.consumer?.started!==true;
}
function renderMonitorMode(){
 const m=current?.monitor_mode,visible=!!m&&current?.consumer?.started===true&&!consumerStarting;
 for(const b of document.querySelectorAll('.monitor-mode-open')){b.hidden=!visible;b.textContent=m?.mode==='detailed'?'任务 / Token':current?.mode==='live_macos'?'启用任务与用量':'基础监控';b.title='查看或切换本机监控范围';}
 if(!visible){if($('monitorModeDialog').open&&!monitorScopeBusy)$('monitorModeDialog').close();return;}
 const health=current?.session_feed?.health;
 $('monitorModeCurrent').textContent=m.mode==='detailed'?'当前：'+(m.session_modules||[]).map(id=>names[id]).join('、')+' · '+(current?.monitor_control?.paused?'已暂停':label(health||'unknown'))+(health==='no_sources'?'。还没有可核实的本地记录。':''):'当前：基础进程监控（未读取会话）。';
 const holder=$('monitorModeChoices'),key=JSON.stringify(m.choices),hadChoices=holder.children.length>0,selectedIds=new Set([...holder.querySelectorAll('input:checked')].map(x=>x.value));
 if(key!==monitorScopeKey){
  monitorScopeKey=key;holder.replaceChildren();
  for(const c of m.choices||[]){
   if(!Object.hasOwn(names,c.id))continue;
   const row=elem('div',undefined,'monitor-mode-choice'),lab=elem('label'),input=elem('input');input.type='checkbox';input.value=c.id;input.disabled=c.state!=='available'||c.process_enabled!==true;
   input.checked=!input.disabled&&(hadChoices?selectedIds.has(c.id):(m.session_modules||[]).includes(c.id));input.addEventListener('change',updateScopeButtons);
   const text=elem('span');text.append(elem('strong',names[c.id]),elem('small',(current?.mode==='live_macos'&&c.state==='available'?'内置 · 近 14 天，最多 24 个文件':scopeStateLabels[c.state]||'状态未知')+(c.process_enabled?'':' · 进程观察未启用')+(['kimi-code','minimax-code'].includes(c.id)?' · 会话及部分用量':' · 任务与用量记录')));lab.append(input,text);row.append(lab);
   if(c.state==='not_installed'&&c.bundled){const b=elem('button','安装本地会话组件');b.type='button';b.addEventListener('click',()=>scopeCompanion(c.id));row.append(b);}
   else if(c.state==='available'&&!c.process_enabled){const b=elem('button','启用进程观察');b.type='button';b.addEventListener('click',()=>scopeProcess(c.id));row.append(b);}
   holder.append(row);
  }
 }
 updateScopeButtons();
}
function resetScopeOptions(){
 $('monitorModeConsent').checked=false;monitorScopeKey='';$('monitorModeChoices').replaceChildren();
 for(const id of ['monitorModeStatus'])$(id).textContent='';
}
for(const b of document.querySelectorAll('.monitor-mode-open'))b.addEventListener('click',()=>{if(!current?.monitor_mode||monitorScopeBusy)return;resetScopeOptions();renderMonitorMode();$('monitorModeDialog').showModal();});
$('monitorModeClose').addEventListener('click',()=>{if(!monitorScopeBusy)$('monitorModeDialog').close();});
$('monitorModeDialog').addEventListener('cancel',e=>{if(monitorScopeBusy)e.preventDefault();});
$('monitorModeConsent').addEventListener('change',updateScopeButtons);
async function scopeRequest(route,payload){
 const res=await fetch('/api/monitor/'+route,{method:'POST',headers:{'X-Graph-Token':token,...(payload?{'Content-Type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{})}),doc=await res.json().catch(()=>({}));
 return {res,doc};
}
async function switchScope(mode){
 if(monitorDisconnected||monitorScopeBusy)return;
 const ids=selectedScopeIds();if(mode==='detailed'&&(!ids.length||!$('monitorModeConsent').checked))return;
 monitorScopeBusy=true;monitorScopeEpoch++;updateScopeButtons();updateMonitorButton();$('monitorModeStatus').textContent='正在核实并切换本机采集器…';
 try{
  const {res,doc}=await scopeRequest('mode',mode==='basic'?{mode}:{mode,session_modules:ids,consent:'local_session_metadata_v1'});
  if(doc.changed){
   monitorScopeRevision=doc.revision;clearScopeMemory();
   current={...current,monitor_mode:doc,monitor_control:doc.monitor_control,history_retention:doc.history_retention,session_feed:{health:doc.mode==='basic'?'disabled':'unavailable',nodes:[]},task_observation:null,usage_summary:null,diagnostic_log:{entries:[]},task_receipts:{state:'disabled'}};
   monitorScopeKey='';$('monitorModeChoices').replaceChildren();$('monitorModeConsent').checked=false;render();
  }
  if(!res.ok)throw Error(doc.error);
  $('monitorModeStatus').textContent=doc.mode==='basic'?'已停止会话采集。':'已选择所需工具。记录可能需要等待采集。';
  if(!$('monitorModeDialog').open)return;
  if(!doc.failed)$('monitorModeDialog').close();
 }catch(e){$('monitorModeStatus').textContent=scopeError(e.message);}
 finally{monitorScopeBusy=false;monitorScopeEpoch++;renderMonitorMode();updateMonitorButton();}
}
async function scopeCompanion(id){
 if(monitorScopeBusy||!confirm('验证并安装发行包中的 '+names[id]+' 会话观察组件？仅安装本地组件，不执行或读取会话；之后须另行选择监控范围。'))return;
 monitorScopeBusy=true;monitorScopeEpoch++;updateScopeButtons();
 try{const {res,doc}=await scopeRequest('session-install/'+id);if(!res.ok)throw Error(doc.error);$('monitorModeStatus').textContent='本地组件已安装并验证。选择工具并同意后才会开始读取。';}
 catch(e){$('monitorModeStatus').textContent=scopeError(e.message);}
 finally{monitorScopeBusy=false;monitorScopeEpoch++;monitorScopeKey='';updateScopeButtons();}
}
async function scopeProcess(id){
 if(monitorScopeBusy)return;monitorScopeBusy=true;monitorScopeEpoch++;updateScopeButtons();
 try{await consumerPost('enable/'+id);$('monitorModeStatus').textContent='进程观察已启用；会话读取仍需单独确认。';}
 catch(e){$('monitorModeStatus').textContent=scopeError(e.message);}
 finally{monitorScopeBusy=false;monitorScopeEpoch++;monitorScopeKey='';updateScopeButtons();}
}
$('monitorModeBasic').addEventListener('click',()=>switchScope('basic'));
$('monitorModeDetailed').addEventListener('click',()=>switchScope('detailed'));
function render(){
 syncArchiveStatus();
 const replay=current.mode==='replay_capture';
 if(replay&&!replayInitialized){$('history').checked=true;replayInitialized=true;}
 syncModuleFilters();flatten();renderMacActivity();renderResources();
 badge($('mode'),replay?'录制回放 · '+(current.evidence_class==='synthetic'?'合成':'实机'):current.mode==='live_macos'?'macOS 实时':current.mode==='live_linux'?'Linux 实时':'Windows 实时',replay?'replay':'ready');
 const processState=current.process_streams?.[0]?.health||'unavailable',metrics=displayed();
 $('processCount').textContent=metrics.runtimeCount;
 $('processBreakdown').textContent=metrics.rawCount+' 原始进程 / '+metrics.services+' 后台 / '+metrics.folded.size+' 已折叠'+(metrics.unresolvedLaunchers?' / '+metrics.unresolvedLaunchers+' 未折叠启动器':'');
 $('edgeCount').textContent=[...edgesById.values()].filter(e=>e.kind==='process_ancestry'&&e.confidence==='confirmed'&&(replay||e.status==='observed')).length;
 $('sessionCount').textContent=(current.session_feed?.nodes||[]).filter(n=>n.status==='observed').length;
 $('healthLabel').textContent=label(processState);
 $('healthNote').textContent=processState==='degraded'?'有些信息暂时读不到，已显示的信息仍有效':current.identity_quality==='isolated_service_run'?'本次启动内的信息可靠':'系统进程与会话信息分开核实';
 badge($('connection'),current?.monitor_control?.paused?'监控已暂停':replay?'固定快照':label(processState),current?.monitor_control?.paused?'neutral':replay?'replay':processState);
 $('lastSeen').textContent='刷新 '+humanTime(current.timestamp_ms);
 $('graphViewMode').textContent=replay?'· 历史回放':current?.monitor_control?.paused?'· 已暂停':'';
 $('notice').classList.toggle('attention',!!current?.monitor_control?.paused||replay||processState!=='ready');
 $('notice').textContent=current?.monitor_control?.paused?'已暂停采集，实际 CLI 继续运行。':replay?'历史回放，不是正在运行的 CLI。':processState!=='ready'?'采集状态：'+label(processState)+'。'+(processState==='degraded'?'部分信息暂不可用。':''):'连线仅表示已确认的启动关系，不代表任务传输。';
 if(metrics.hidden)$('notice').textContent+=' 有 '+metrics.hidden+' 个历史节点未展示。';
 renderGraph(metrics);renderDetail();renderSources();
 // Leave notifications and telemetry live even when their lists are hidden.
 const mac=current.mode==='live_macos';
 if(!mac||activePage==='sessions')renderSessions();
 renderTelemetry();
 if(!mac||activePage==='tasks')renderTasks();
 renderReceipts();renderCliHelp();renderSidebarTools();renderRecentActivity();renderConsumer();renderMonitorMode();syncNotificationOptions();updateMonitorButton();observeNotifications();
}
for(const c of document.querySelectorAll('.toolbar input'))c.addEventListener('change',()=>{if(current)render();});
let lastWidth=0;
new ResizeObserver(entries=>{const width=Math.round(entries[0].contentRect.width);if(width>0&&width!==lastWidth){lastWidth=width;if(current)renderGraph();}}).observe($('graphScroll'));
async function refresh(){
 if(!/^[a-f0-9]{64}$/.test(token)){badge($('connection'),'缺少访问授权','unavailable');$('notice').classList.add('attention');$('notice').textContent='请使用启动终端打印的本机浏览器链接。';return;}
 try{const epoch=monitorScopeEpoch;const res=await fetch('/api/graph',{headers:{'X-Graph-Token':token},cache:'no-store'});if(!res.ok)throw new Error(res.status===401?'unauthorized':'unavailable');const next=await res.json();if(epoch===monitorScopeEpoch&&!monitorScopeBusy){const revision=next?.monitor_mode?.revision??null;if(monitorScopeRevision!==null&&revision!==monitorScopeRevision){clearScopeMemory();resetScopeOptions();if($('monitorModeDialog').open)$('monitorModeDialog').close();}monitorDisconnected=false;monitorScopeRevision=revision;current=next;render();}}
 catch{
  monitorDisconnected=true;
  if(current){
   const stale=n=>n.status==='observed'?{...n,status:'stale'}:n;
   current={...current,process_streams:(current.process_streams||[]).map(x=>({...x,health:'unavailable',nodes:(x.nodes||[]).map(stale),edges:(x.edges||[]).map(stale)})),session_feed:current.session_feed?{...current.session_feed,health:current.session_feed.health==='disabled'?'disabled':'unavailable',nodes:(current.session_feed.nodes||[]).map(stale)}:null,usage_summary:current.usage_summary?{...current.usage_summary,state:'stale'}:null,task_observation:current.task_observation?{...current.task_observation,connection_state:'stale'}:null};
   render();renderReceipts(true);
  }
  observeNotifications(true);badge($('connection'),'连接已断开','unavailable');$('notice').classList.add('attention');$('notice').textContent='本地服务暂不可用，正在自动重试。显示的记录并非实时，实际 CLI 不受影响。';
 }
 setTimeout(refresh,1000);
}
refresh();

