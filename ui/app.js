'use strict';
import {processView,graphLayout,routeEdgePaths,isFreshRelation,graphEmptyState,confirmedDescendants,collapseProcessSubtrees,processOverview,NW,NH} from '/process-view.mjs';
import {usageCoverage} from '/usage-coverage.mjs';
import {resourceView,observedTaskSpan,observedReceiptSpan} from '/resource-view.mjs';
import {receiptFlowView} from '/receipt-flow.mjs';
import {receiptMap} from '/receipt-map.mjs';
import {attentionView} from '/attention-view.mjs';
import {authenticationGuide} from '/auth-guide.mjs';
import {diagnosticView,diagnosticExport} from '/diagnostic-view.mjs';
import {demoSnapshot} from '/demo-snapshot.mjs';
import {projectView} from '/project-view.mjs';
import {makeProblemReport} from '/problem-report.mjs';
import {readLocale,persistLocale,localizeStatic,translate} from '/i18n.mjs';
const languageStorage=()=>{try{return globalThis.localStorage;}catch{return null;}};
const locale=readLocale(languageStorage()),tr=text=>translate(locale,text);
localizeStatic(document,locale);
const demoMode=location.hash==='#demo';
for(const b of document.querySelectorAll('[data-language-toggle]')){
 b.textContent=locale==='en'?'中文':'EN';
 b.setAttribute('aria-label',locale==='en'?'Switch to Chinese':'切换为英文');
 b.title=b.getAttribute('aria-label');
 b.addEventListener('click',()=>{
  if(persistLocale(languageStorage(),locale==='en'?'zh-CN':'en'))location.reload();
 });
}
const apiFetch=(...args)=>demoMode?Promise.reject(Error('DEMO_READ_ONLY')):fetch(...args);
const $=id=>document.getElementById(id);
const themeMedia=matchMedia('(prefers-color-scheme: dark)');
let themeChoice=null;
if(!demoMode)try{const stored=localStorage.getItem('cliGraphTheme');if(stored==='light'||stored==='dark')themeChoice=stored;}catch{}
function setTheme(theme){document.documentElement.dataset.theme=theme;$('themeToggle').setAttribute('aria-pressed',String(theme==='dark'));$('themeLabel').textContent=theme==='dark'?tr('浅色'):tr('深色');}
setTheme(themeChoice||(themeMedia.matches?'dark':'light'));
$('themeToggle').addEventListener('click',()=>{themeChoice=document.documentElement.dataset.theme==='dark'?'light':'dark';setTheme(themeChoice);if(!demoMode)try{localStorage.setItem('cliGraphTheme',themeChoice);}catch{}});
themeMedia.addEventListener('change',()=>{if(!themeChoice)setTheme(themeMedia.matches?'dark':'light');});
const SVG='http://www.w3.org/2000/svg';
const names={'codex':'Codex','kimi-code':'Kimi Code','minimax-code':'MiniMax Code','dsh':'DSH CLI'};
const roles={codex_launcher:tr('启动器'),codex_native:tr('CLI 本体'),codex_app_server:tr('后台服务'),codex_exec:tr('执行进程'),codex_desktop:tr('桌面端进程')};
const roleLabel=n=>roles[n?.runtime_role]||tr('角色未知');
const titleFor=n=>(names[n.harness]||n.harness)+(n.runtime_role?' · '+roleLabel(n):'');
const stateText={observed:tr('已检测到'),stale:tr('暂未检测到'),exited:tr('已退出'),closed:tr('已关闭'),ready:tr('正常'),degraded:tr('部分信息可见'),unavailable:tr('连接中断'),no_sources:tr('未找到可用数据'),disabled:tr('未启用'),unknown:tr('未知'),generating:tr('生成中'),tools:tr('工具执行'),idle:tr('记录显示空闲')};
const nodesById=new Map(),edgesById=new Map();let current=null,selected=null,replayInitialized=false;
let token=demoMode?'':location.hash.slice(1);
if(!demoMode)try{if(/^[a-f0-9]{64}$/.test(token)){sessionStorage.setItem('cliGraphToken',token);history.replaceState(null,'',location.pathname);}else token=sessionStorage.getItem('cliGraphToken')||'';}catch{}
const label=x=>demoMode&&x==='observed'?tr('示例在线'):stateText[x]||x||tr('未知');
const humanTime=x=>{if(!Number.isFinite(x)||x<=0)return '—';try{return new Date(x).toLocaleTimeString(locale,{hour12:false});}catch{return '—';}};
const elem=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
function svgElement(tag,attrs={},text){const e=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!==undefined)e.textContent=text;return e;}
function badge(e,txt,kind='neutral'){e.textContent=txt;e.className='badge '+kind;}
const vendors=()=>new Set([...document.querySelectorAll('.vendor input[value]:checked')].map(x=>x.value));
const fullView=()=>processView([...nodesById.values()],[...edgesById.values()],{raw:$('rawProcesses').checked});
let previousModuleKey='';const collapsedRoots=new Set();let graphFocus=false,groupOverviewKey='';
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
function flatten(){nodesById.clear();edgesById.clear();for(const s of current?.process_streams||[]){for(const n of s.nodes||[])nodesById.set(n.id,n);for(const e of s.edges||[])edgesById.set(e.id,e);}for(const id of collapsedRoots)if(!nodesById.has(id))collapsedRoots.delete(id);}
function displayed(){
 const enabled=vendors(),hist=$('history').checked,pv=fullView();$('graphViewDetails').querySelector('summary').textContent=tr('筛选')+(($('rawProcesses').checked||$('groupProcesses').checked||$('graphZoom').value!=='1'||$('graphPan').checked||collapsedRoots.size>0||hist||[...document.querySelectorAll('.vendor-filters input')].some(e=>!e.closest('label').hidden&&!e.checked))?tr(' · 已启用'):'');
 const before=pv.nodes.filter(n=>hist||n.status==='observed');const nodes=before.filter(n=>enabled.has(n.harness));
 nodes.sort((a,b)=>(b.status==='observed')-(a.status==='observed')||b.last_seen_ms-a.last_seen_ms||a.id.localeCompare(b.id));
 const matchingIds=new Set(nodes.map(n=>n.id)),matchingEdges=pv.edges.filter(e=>e.kind==='process_ancestry'&&e.confidence==='confirmed'&&matchingIds.has(e.from)&&matchingIds.has(e.to)&&(hist||e.status==='observed'));
 const collapsed=collapseProcessSubtrees(nodes,matchingEdges,collapsedRoots),visible=collapsed.nodes.slice(0,350),ids=new Set(visible.map(n=>n.id));
 const edges=collapsed.edges.filter(e=>ids.has(e.from)&&ids.has(e.to));
 $('resetSubtrees').hidden=collapsedRoots.size===0;
 return {...pv,nodes:visible,edges,hidden:collapsed.nodes.length-visible.length,collapsedCount:collapsed.hidden.size,collapseCounts:collapsed.counts,matchingNodes:nodes,matchingEdges,filteredNodes:before.length-nodes.length};
}
function openDemo(){if(consumerBusy||consumerStarting||monitorScopeBusy||monitorBusy||archiveBusy||current?.consumer?.job?.running)return;history.replaceState(null,'','/#demo');location.reload();}
$('consumerDemo').addEventListener('click',openDemo);$('emptyDemo').addEventListener('click',openDemo);
$('demoExit').addEventListener('click',()=>{if(!demoMode)return;history.replaceState(null,'','/');location.reload();});
function choose(kind,id){selected={kind,id};$('inspectorDetails').open=true;renderGraph();renderDetail();$('inspectorDetails').querySelector('summary').focus({preventScroll:true});}
function accessible(e,kind,id){e.setAttribute('tabindex','0');e.setAttribute('role','button');e.dataset.key=kind+':'+id;e.addEventListener('click',ev=>{ev.stopPropagation();choose(kind,id);});e.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();choose(kind,id);}});}
let emptyAction='';
function renderGraphEmpty(ds){
 const c=current?.consumer,mods=current?.module_catalog;
 const state=graphEmptyState({paused:current?.monitor_control?.paused===true,disconnected:monitorDisconnected,replay:current?.mode==='replay_capture',health:current?.process_streams?.[0]?.health,enabledAdapters:Array.isArray(mods)?mods.filter(m=>m.enabled===true).length:null,observedNodes:ds.rawCount,filteredNodes:ds.filteredNodes,cliCatalog:c?.entries||current?.cli_help?.clis});
 const labels={paused:[tr('已暂停监控'),tr('实际 CLI 仍继续运行。'),tr('恢复监控'),'resume'],disconnected:[tr('采集暂不可用'),tr('正在自动重试；暂时无法确认工具状态。'),'',''],replay:[tr('此回放暂无节点'),tr('所选记录没有可展示的进程。'),'',''],no_adapters:[tr('尚未启用观察工具'),tr('选择需要观察的工具，或稍后接入。'),tr('选择工具'),'tools'],filtered:[tr('当前筛选无结果'),tr('有进程被筛选条件隐藏。'),tr('重置筛选'),'reset'],no_tools:[tr('接入你的第一个 AI 工具'),tr('尚未在可检测路径发现 CLI。'),tr('接入工具'),'tools'],unavailable:[tr('等待采集信息'),tr('暂未获得可核实的进程数据。'),'',''],waiting:[tr('等待工具运行'),tr('未观察到正在运行的已选工具；启动 CLI 后节点会自动出现。'),'','']};
 const [title,desc,action,kind]=labels[state];$('emptyTitle').textContent=title;$('emptyDescription').textContent=desc;$('empty').dataset.state=state;
 const b=$('emptyAction');emptyAction=kind;b.textContent=action;b.hidden=!kind;b.disabled=kind==='resume'&&(current?.monitor_control?.supported!==true||current?.consumer?.started===false||monitorDisconnected||monitorBusy||monitorScopeBusy);
}
$('emptyAction').addEventListener('click',()=>{
 if(emptyAction==='reset'){for(const c of document.querySelectorAll('.vendor-filters input'))c.checked=true;render();}
 else if(emptyAction==='resume')$('pauseMonitoring').click();
 else if(emptyAction==='tools'){if(!$('consumerTools').hidden){if($('consumerToolCards').hidden)$('consumerToolsToggle').click();$('consumerToolsToggle').focus({preventScroll:true});}else activatePage('tools');}
});
function renderProcessGroups(ds){
 const holder=$('processGroupCards'),groups=processOverview(ds.matchingNodes);
 const key=JSON.stringify(groups);if(key===groupOverviewKey)return;groupOverviewKey=key;const focused=document.activeElement?.dataset?.group;holder.replaceChildren();
 for(const g of groups){const card=elem('article',undefined,'process-group-card');card.append(elem('h3',names[g.harness]||g.harness),elem('strong',g.count),elem('p',tr('已观测：')+g.observed+' · '+tr('其他状态：')+g.other,'muted'));const b=elem('button',tr('查看节点'));b.type='button';b.dataset.group=g.harness;b.addEventListener('click',()=>{for(const c of document.querySelectorAll('.vendor-filters input'))c.checked=c.value===g.harness;$('groupProcesses').checked=false;collapsedRoots.clear();selected=null;render();});card.append(b);holder.append(card);}
 if(focused)[...holder.querySelectorAll('[data-group]')].find(b=>b.dataset.group===focused)?.focus({preventScroll:true});
}
function setGraphFocus(value){
 graphFocus=value;document.body.classList.toggle('graph-focus',value);$('focusGraph').setAttribute('aria-pressed',String(value));textOf($('focusGraph'),value?tr('退出专注'):tr('专注图谱'));$('exitGraphFocus').hidden=!value;
 if(value){$('graphViewDetails').open=false;$('exitGraphFocus').focus({preventScroll:true});}else $('graphScroll').focus({preventScroll:true});
 if(current&&!$('page-overview').hidden)requestAnimationFrame(()=>renderGraph());
}
$('focusGraph').addEventListener('click',()=>setGraphFocus(!graphFocus));$('exitGraphFocus').addEventListener('click',()=>setGraphFocus(false));
$('resetSubtrees').addEventListener('click',()=>{collapsedRoots.clear();render();});
$('selectAllTools').addEventListener('click',()=>{for(const c of document.querySelectorAll('.vendor-filters input'))c.checked=true;render();});
$('graphZoom').addEventListener('change',()=>{if(current)renderGraph();});
$('graphPan').addEventListener('change',()=>{if(current)renderGraph();});
let graphDrag=null;
$('graphScroll').addEventListener('pointerdown',e=>{
 const canvas=$('graphScroll');if(!$('graphPan').checked||$('groupProcesses').checked||e.pointerType!=='mouse'||e.button!==0||!(e.target===canvas||e.target===$('graph')||e.target.closest?.('.lane')))return;
 graphDrag={id:e.pointerId,x:e.clientX,scroll:canvas.scrollLeft};canvas.setPointerCapture(e.pointerId);canvas.classList.add('dragging');e.preventDefault();
});
$('graphScroll').addEventListener('pointermove',e=>{if(graphDrag?.id===e.pointerId)$('graphScroll').scrollLeft=graphDrag.scroll+graphDrag.x-e.clientX;});
function stopGraphDrag(e){if(graphDrag?.id!==e.pointerId)return;const canvas=$('graphScroll');graphDrag=null;canvas.classList.remove('dragging');if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);}
for(const type of ['pointerup','pointercancel','lostpointercapture'])$('graphScroll').addEventListener(type,stopGraphDrag);

let routeGeometryKey='',routeGeometry=new Map(),layoutKey='',savedLayout=null,graphDom=null;
const attr=(e,key,value)=>{const text=String(value);if(e.getAttribute(key)!==text)e.setAttribute(key,text);};
const textOf=(e,value)=>{const text=String(value);if(e.textContent!==text)e.textContent=text;};
function initGraphDom(svg){
 const def=svgElement('defs'),arrow=svgElement('marker',{id:'arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'});
 arrow.append(svgElement('path',{d:'M0 0 L10 5 L0 10z',class:'arrow-point'}));def.append(arrow);
 const lanes=svgElement('g',{'aria-hidden':'true'}),edges=svgElement('g'),nodes=svgElement('g');
 svg.replaceChildren(def,lanes,edges,nodes);
 return {svg,lanes,edges,nodes,laneItems:new Map(),edgeItems:new Map(),nodeItems:new Map()};
}
// Remove only retired IDs; do not move an element whose layer order is already right.
// Maintaining element identity preserves keyboard focus and active visual state.
function reconcileLayer(layer,items,ids,create,update){
 const keep=new Set(ids);for(const [id,item] of items)if(!keep.has(id)){item.el.remove();items.delete(id);}
 let cursor=layer.firstElementChild;
 for(const id of ids){let item=items.get(id);if(!item){item=create(id);items.set(id,item);}
  update(item,id);if(item.el!==cursor)layer.insertBefore(item.el,cursor);cursor=item.el.nextElementSibling;
 }
}
function renderGraph(precomputed=null){
 if(!current||$('page-overview').hidden)return;
 const svg=$('graph'),canvas=$('graphScroll'),ds=precomputed||displayed(),oldFocused=document.activeElement?.dataset?.key,enabled=[...vendors()],width=Math.min(canvas.clientWidth,1100);
 const grouped=$('groupProcesses').checked&&ds.matchingNodes.length>0;$('processGroupOverview').hidden=!grouped;canvas.classList.toggle('pan-enabled',$('graphPan').checked&&!grouped);
 if(grouped){svg.toggleAttribute('hidden',true);$('empty').hidden=true;textOf($('scrollHint'),tr('按工具概览 · 查看节点返回精确图'));renderProcessGroups(ds);return;}
 const nextLayoutKey=JSON.stringify([width,enabled,ds.nodes.map(n=>[n.id,n.harness,n.status,n.runtime_role,n.first_seen_ms]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
 if(nextLayoutKey!==layoutKey||!savedLayout){savedLayout=graphLayout(ds.nodes,width,enabled);layoutKey=nextLayoutKey;}
 const layout=savedLayout,{positions}=layout,zoom=Number($('graphZoom').value)||1;layout.overflow=layout.width*zoom>canvas.clientWidth;
 const scroll=canvas.scrollLeft;if(!graphDom||graphDom.svg!==svg)graphDom=initGraphDom(svg);
 svg.toggleAttribute('hidden',ds.nodes.length===0);$('empty').hidden=ds.nodes.length>0;if(!ds.nodes.length)renderGraphEmpty(ds);
 attr(svg,'width',Math.ceil(layout.width*zoom));attr(svg,'height',Math.ceil(layout.height*zoom));attr(svg,'viewBox','0 0 '+layout.width+' '+layout.height);
 textOf($('scrollHint'),layout.overflow?tr('向右滚动查看更多节点 · 点击查看证据'):tr('自动适应 · 点击节点或连线查看证据'));
 const lanes=new Map(layout.lanes.map(l=>[l.h,l]));
 reconcileLayer(graphDom.lanes,graphDom.laneItems,[...lanes.keys()],()=>({el:svgElement('text',{y:28,class:'lane'})}),(item,id)=>{attr(item.el,'x',lanes.get(id).x);textOf(item.el,(names[id]||id).toUpperCase());});
 const geometryKey=JSON.stringify([[...positions.entries()].map(([id,p])=>[id,p.x,p.y]),ds.edges.map(e=>[e.id,e.from,e.to]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
 if(geometryKey!==routeGeometryKey){routeGeometry=routeEdgePaths(ds.edges,positions);routeGeometryKey=geometryKey;}
 const edges=new Map(ds.edges.filter(e=>routeGeometry.has(e.id)).map(e=>[e.id,e]));
 reconcileLayer(graphDom.edges,graphDom.edgeItems,[...edges.keys()].sort((a,b)=>String(a).localeCompare(String(b))),id=>{
  const el=svgElement('g'),path=svgElement('path',{'marker-end':'url(#arrow)'}),title=svgElement('title'),hit=svgElement('path',{class:'edge-hit'});
  path.append(title);accessible(path,'edge',id);hit.addEventListener('click',ev=>{ev.stopPropagation();choose('edge',id);});el.append(path,hit);return {el,path,title,hit,flow:null};
 },(item,id)=>{
  const e=edges.get(id),route=routeGeometry.get(id),fresh=isFreshRelation(e,current.mode,current.timestamp_ms);
  attr(item.path,'d',route.d);attr(item.path,'class','graph-edge '+e.status+(selected?.kind==='edge'&&selected.id===id?' selected':''));attr(item.path,'data-route',route.fallback?'fallback':'routed');attr(item.hit,'d',route.d);
  textOf(item.title,names[nodesById.get(e.from)?.harness]+' → '+names[nodesById.get(e.to)?.harness]+tr('：OS 祖先关系')+(fresh?tr(' / 新观察（非任务传输）'):''));
  if(fresh&&!item.flow){item.flow=svgElement('path',{class:'edge-flow','aria-hidden':'true'});item.el.insertBefore(item.flow,item.hit);}
  else if(!fresh&&item.flow){item.flow.remove();item.flow=null;}
  if(item.flow)attr(item.flow,'d',route.d);
 });
 const nodes=new Map(ds.nodes.map(n=>[n.id,n])),raw=$('rawProcesses').checked;
 reconcileLayer(graphDom.nodes,graphDom.nodeItems,[...positions.keys()],id=>{
  const el=svgElement('g'),box=svgElement('rect',{width:NW,height:NH,rx:10}),dot=svgElement('circle',{cx:15,cy:19,r:4}),title=svgElement('text',{x:27,y:24,class:'node-title'}),meta=svgElement('text',{x:13,y:44,class:'node-meta'}),sub=svgElement('text',{x:13,y:61,class:'node-sub'});
  el.append(box,dot,title,meta,sub);accessible(el,'node',id);return {el,box,dot,title,meta,sub};
 },(item,id)=>{
  const n=nodes.get(id),p=positions.get(id),isSelected=selected?.kind==='node'&&selected.id===id;
  attr(item.el,'transform','translate('+p.x+','+p.y+')');attr(item.el,'class','node-group '+(n.status==='observed'?'':'inactive'));const collapsedCount=ds.collapseCounts.get(id)||0;attr(item.el,'aria-label',titleFor(n)+' PID '+n.process.pid+' '+label(n.status)+(collapsedCount?' · '+tr('已折叠后代：')+collapsedCount:''));
  attr(item.box,'class','node-box '+n.harness+(n.runtime_role==='codex_app_server'?' backend':'')+(isSelected?' selected':''));attr(item.dot,'class','node-dot '+n.harness);
  textOf(item.title,titleFor(n));textOf(item.meta,(raw?tr('编号 ')+n.process.pid+' · ':'')+label(n.status));
  textOf(item.sub,collapsedCount?tr('已折叠后代：')+collapsedCount+' · '+tr('点击查看详情'):ds.byRuntime.has(id)&&!raw?tr('已合并启动器 · 任务情况未知'):tr('最后检测 ')+humanTime(n.last_seen_ms)+tr(' · 任务情况未知'));
 });
 if(canvas.scrollLeft!==scroll)canvas.scrollLeft=scroll;
 if(oldFocused&&document.activeElement?.dataset?.key!==oldFocused){
  const replacement=[...svg.querySelectorAll('[data-key]')].find(el=>el.dataset.key===oldFocused);replacement?.focus({preventScroll:true});
 }
}
function addDetail(container,pairs){const dl=elem('dl');for(const [k,v] of pairs){dl.append(elem('dt',k),elem('dd',String(v??tr('未知'))));}container.append(dl);}
function renderDetail(){
 const d=$('detail'),restoreSubtreeFocus=document.activeElement?.id==='toggleSelectedSubtree';d.replaceChildren();
 if(!selected){d.append(elem('p',tr('点击卡片或连线查看详情，包括进程编号、启动时间和证据。')));return;}
 if(selected.kind==='node'){
  const n=nodesById.get(selected.id);if(!n){selected=null;renderDetail();return;}
  d.append(elem('div',titleFor(n)+' · '+label(n.status),'title'));
  addDetail(d,[[tr('进程角色'),roleLabel(n)],[demoMode?tr('示例进程编号'):tr('进程编号（PID）'),n.process.pid],[tr('启动时间（微秒）'),n.process.start_time_us],[tr('首次观察'),humanTime(n.first_seen_ms)],[tr('最后观察'),humanTime(n.last_seen_ms)],[tr('任务情况'),tr('暂无可核实的任务状态')],[tr('退出证据'),n.exit_reason||'—']]);
  const resource=currentResourceView(),sample=resource.rows.find(r=>r.harness===n.harness&&r.pid===n.process.pid&&r.start_time_us===n.process.start_time_us);
  if(sample)addDetail(d,[[tr('CPU（单核心口径）'),formatCPU(sample.cpu_percent)+(resource.stale?' · '+tr('上次记录'):'')],[tr('内存 RSS / 工作集'),formatMemory(sample.resident_bytes)+(resource.stale?' · '+tr('上次记录'):'')]]);
  const link=fullView().byRuntime.get(n.id);
  if(link)addDetail(d,[[tr('启动器 PID'),link.launcher.process.pid],[tr('启动器启动时间'),link.launcher.process.start_time_us],[tr('OS 直接父子证据'),link.edge.evidence_refs.join(', ')]]);
  const ds=displayed(),descendants=confirmedDescendants(ds.matchingNodes,ds.matchingEdges,n.id),collapsed=collapsedRoots.has(n.id);
  if(descendants.size||collapsed){const b=elem('button',collapsed?tr('展开此子树'):tr('折叠此子树')+' · '+descendants.size);b.type='button';b.id='toggleSelectedSubtree';b.addEventListener('click',()=>{if(collapsedRoots.has(n.id))collapsedRoots.delete(n.id);else collapsedRoots.add(n.id);render();$('toggleSelectedSubtree')?.focus({preventScroll:true});});d.append(b,elem('p',tr('仅隐藏已核实的 OS 后代；不改变进程或生成替代关系。'),'caption'));if(restoreSubtreeFocus)b.focus({preventScroll:true});}
 }else{
  const e=edgesById.get(selected.id);if(!e){selected=null;renderDetail();return;}
  const a=nodesById.get(e.from),b=nodesById.get(e.to);
  d.append(elem('div',(names[a?.harness]||tr('未知'))+' → '+(names[b?.harness]||tr('未知')),'title'));
  addDetail(d,[[tr('关系类型'),tr('系统启动关系（不是任务分发）')],[tr('证据状态'),demoMode?tr('模拟示例，不是本机证据'):tr('已核实')],[tr('当前状态'),label(e.status)],[tr('父子 PID'),(a?.process.pid??'—')+' → '+(b?.process.pid??'—')],[tr('原始链路长度'),(e.os_path?.length||1)-1],[tr('首次观察'),humanTime(e.first_seen_ms)],[tr('最后观察'),humanTime(e.last_seen_ms)],[tr('证据引用'),(e.evidence_refs||[]).join(', ')]]);
 }
}
function renderSources(){
 const s=$('sources');s.replaceChildren();const p=current?.process_streams?.[0],q=current?.session_feed;
 const partitions=Array.isArray(q?.partitions)?q.partitions.filter(x=>Array.isArray(x.modules)&&x.modules.every(m=>Object.hasOwn(names,m))).map(x=>[x.modules.map(m=>names[m]).join(' / ')+tr(' 会话'),x.health]):[];
 for(const [name,value] of [[(demoMode?tr('模拟进程'):current?.mode==='live_macos'||current?.cli_help?.platform==='darwin'||p?.context?.source==='cli-graph-macos-modular'?tr('macOS 系统进程'):current?.mode==='live_linux'||['agentspeed-linux-p1','cli-graph-linux-modular'].includes(p?.context?.source)?tr('Linux 系统进程'):tr('Windows 系统进程')),p?.health||'unavailable'],[demoMode?tr('模拟会话'):tr('本地会话信息'),q?.health||'unavailable'],...partitions,[tr('实际任务分发'),'unknown']]){
  const row=elem('div',undefined,'source'),b=elem('span');badge(b,label(value),['ready','degraded','unavailable'].includes(value)?value:'neutral');row.append(elem('span',name),b);s.append(row);
 }
}
const resourceFormat=new Intl.NumberFormat(locale,{maximumFractionDigits:1});
const formatCPU=x=>typeof x==='number'&&Number.isFinite(x)?resourceFormat.format(x)+'%':tr('未知');
const formatMemory=x=>Number.isSafeInteger(x)&&x>=0?resourceFormat.format(x/1048576)+' MiB':tr('未知');
const formatSpan=x=>Number.isSafeInteger(x)&&x>=0?resourceFormat.format(x/1000)+' s':tr('未知');
function currentResourceView(){return resourceView(current?.resource_summary,{demo:demoMode,stale:monitorDisconnected||current?.monitor_control?.paused===true||current?.mode==='replay_capture'});}
let resourceViewKey='';
function renderResources(){
 if($('page-sessions').hidden)return;const v=currentResourceView(),holder=$('resourceGroups'),rows=$('resourceRows');
 const key=JSON.stringify(v);if(key===resourceViewKey)return;resourceViewKey=key;holder.replaceChildren();rows.replaceChildren();
 badge($('resourceState'),demoMode?tr('模拟记录'):v.state==='unknown'?tr('未知'):v.stale?tr('上次记录'):tr('可核实部分'),demoMode?'replay':v.state==='observed_partial'&&!v.stale?'ready':'neutral');
 textOf($('resourceStatus'),demoMode?tr('模拟资源数值，不代表本机用量。'):v.state==='unknown'?tr('暂无可核实的资源采样。'):tr('最近采样：')+humanTime(v.observed_at_ms)+(v.stale?' · '+tr('非实时记录'):''));
 for(const g of v.groups){const card=elem('article',undefined,'resource-card');card.append(elem('h3',names[g.harness]||g.harness),elem('strong',tr('CPU（单核心口径）')+' · '+formatCPU(g.cpu_percent)),elem('span',tr('内存 RSS / 工作集')+' · '+formatMemory(g.resident_bytes),'muted'),elem('small',tr('CPU 采样覆盖：')+g.cpu_count+'/'+g.eligible+' · '+tr('内存：')+g.memory_count+'/'+g.eligible,'muted'));holder.append(card);}
 if(!v.groups.length)holder.append(elem('p',tr('暂无可核实的资源采样。'),'muted'));
 for(const r of v.rows.slice(0,100)){const p=elem('div',undefined,'resource-row');p.append(elem('span',(names[r.harness]||r.harness)+' · PID '+r.pid),elem('span',formatCPU(r.cpu_percent)),elem('span',formatMemory(r.resident_bytes)));rows.append(p);}
 if(v.rows.length>100)rows.append(elem('p',tr('仅展示前 100 个进程，工具汇总包含全部可核实采样。'),'caption'));
}
function renderSessions(){
 const list=$('sessionList'),q=current?.session_feed;list.replaceChildren();
 badge($('sessionHealth'),label(q?.health),['ready','degraded','unavailable'].includes(q?.health)?q.health:'neutral');
 const selectedVendors=vendors(),hist=$('history').checked;
 const nodes=(q?.nodes||[]).filter(n=>selectedVendors.has(n.harness)&&(hist||n.status==='observed')).slice(0,200);
 if(!nodes.length){list.append(elem('p',tr('暂无观察会话（或当前为回放模式）'),'muted'));return;}
 for(const n of nodes){const box=elem('div',undefined,'session-card '+n.status);box.append(elem('strong',names[n.harness]),elem('span',label(n.phase)+' · '+label(n.status),'phase'),elem('small',tr('会话 ')+String(n.id).split(':').at(-1).slice(0,12)+'   '+humanTime(n.last_seen_ms)));list.append(box);}
}
let exportable=[];
const number=x=>Number.isSafeInteger(x)&&x>=0?new Intl.NumberFormat(locale).format(x):tr('未知');
let usageDetailKey='';
const coverageLabels={input:tr('输入'),output:tr('输出'),cache_read:tr('缓存读取'),cache_write:tr('缓存写入'),reasoning:tr('推理')};
function coverageBrief(g){const v=usageCoverage(g);return v&&v.records>0?tr('输入输出均有记录 ')+number(v.both)+'/'+number(v.records)+tr(' · 仅一侧 ')+number(v.one)+tr(' · 两侧未提供 ')+number(v.neither):null;}
function renderUsageDetails(u){
 if(!$('usageDetails').open)return;
 const rows=$('usageDetailRows'),openGroups=new Set([...rows.querySelectorAll('details[data-coverage-key][open]')].map(x=>x.dataset.coverageKey));const hint=$('usageGroupHint'),group=$('usageGroup').value;
 if(!u||!['observed_partial','stale'].includes(u.state)){usageDetailKey='';rows.replaceChildren();hint.textContent=tr('未接入可核验的用量信息');rows.append(elem('p',tr('暂无明细。'),'muted'));return;}
 let groups,unknown=null,titleForGroup;
 if(group==='task'){groups=u.by_task;unknown=u.unattributed_task;hint.textContent=tr('仅有明确响应与任务 ID 的用量可以关联。');titleForGroup=k=>{const [h,,t]=k.split(':');return (names[h]||tr('工具'))+tr(' · 任务 #')+anon(t);};}
 else if(group==='workspace'){groups=u.by_current_workspace;unknown=u.unattributed_current_workspace;hint.textContent=tr('按当前会话工作区归组，不是历史项目计费。');titleForGroup=projectLabel;}
 else if(group==='session'){groups=u.by_session;hint.textContent=tr('匿名会话编号；不可由进程推断。');titleForGroup=k=>{const [h,id]=k.split(':');return (names[h]||tr('工具'))+tr(' · 会话 #')+anon(id);};}
 else if(group==='model'){groups=u.by_model;hint.textContent=tr('模型身份仅用匿名编号显示。');titleForGroup=k=>{const [h,id]=k.split(':');return (names[h]||tr('工具'))+tr(' · 模型 ')+(id==='unknown'?tr('未知'):'#'+anon(id));};}
 else if(group==='time'){groups=u.by_time_window;hint.textContent=tr('截止最后一次采集的近 1 小时、24 小时、7 天（区间重叠，不相加）。')+(u.future_timestamp_records?tr(' 有 ')+u.future_timestamp_records+tr(' 条时间异常记录不纳入时间统计。'):'');titleForGroup=k=>({hour:tr('最近 1 小时'),day:tr('最近 24 小时'),week:tr('最近 7 天')})[k]||tr('未知时间');}
 else{groups=u.by_module;hint.textContent=tr('按工具归总已观察的部分用量。');titleForGroup=k=>names[k]||tr('未知工具');}
 if(u.state==='stale')hint.textContent+=tr(' 已断开，显示上次记录。');
 if(u.truncated)hint.textContent+=tr(' 已达到记录上限。');
 const safe=(Array.isArray(groups)?groups:[]).filter(g=>typeof g?.key==='string'&&g.key.length<=200&&Number.isSafeInteger(g.records)&&(g.records>0||group==='time'&&g.records===0));
 const key=JSON.stringify([group,hint.textContent,safe.slice(0,60).map(g=>[titleForGroup(g.key),g]),safe.length,unknown]);if(key===usageDetailKey)return;usageDetailKey=key;rows.replaceChildren();
 function add(g,title){
  const box=elem('div',undefined,'usage-detail-card');box.append(elem('strong',title),elem('span',number(g.known_token_sum)+tr(' Token（可见部分） · ')+number(g.records)+tr(' 条记录'),'usage-detail-total'),elem('small',tr('输入 ')+number(g.counts?.input)+tr(' · 输出 ')+number(g.counts?.output)),elem('small',tr('缓存读取 ')+number(g.counts?.cache_read)+tr(' · 缓存写入 ')+number(g.counts?.cache_write)+tr(' · 推理 ')+number(g.counts?.reasoning)));
  const c=usageCoverage(g),brief=coverageBrief(g);if(brief&&c){const details=elem('details',undefined,'disclosure usage-coverage-details');details.dataset.coverageKey=group+':'+(g.key||'ungrouped');details.open=openGroups.has(details.dataset.coverageKey);details.append(elem('summary',brief),elem('small',tr('仅统计已观察的响应；上游未区分真实零值与缺失。不是完整账单。'),'muted'));
   for(const f of c.fields)details.append(elem('small',coverageLabels[f.id]+'：'+number(f.reported)+tr(' 条有数值，')+number(f.unreported)+tr(' 条未提供')));
   box.append(details);
  }rows.append(box);
 }
 for(const g of safe.slice(0,60))add(g,titleForGroup(g.key));
 if(unknown?.records>0)add(unknown,group==='workspace'?tr('未分组或多个工作区'):tr('无法对应任务'));
 if(safe.length>60)rows.append(elem('p',tr('仅显示前 60 组；总计仍包含全部已观察记录。'),'muted'));
 if(!safe.length&&!unknown?.records)rows.append(elem('p',tr('该维度没有足够的核实信息。'),'muted'));
}
$('usageGroup').addEventListener('change',()=>renderUsageDetails(current?.usage_summary));
$('usageDetails').addEventListener('toggle',()=>renderUsageDetails(current?.usage_summary));
function renderTelemetry(){
 const u=current?.usage_summary;renderUsageDetails(u);
 $('usageTotal').textContent=Number.isSafeInteger(u?.known_token_sum)&&u.known_token_sum>=0?number(u.known_token_sum):tr('未统计');
 $('usageFreshness').hidden=u?.state!=='stale';$('usageNote').textContent=u?.state==='stale'?tr('上次观察的部分数据（已断开）'):u?.state==='observed_partial'?tr('已核实的部分用量，不是额度'):tr('未接入可核验的用量源');
 if(u?.counts&&u.state!=='unknown')$('usageTotal').title=tr('输入 ')+number(u.counts.input)+tr(' · 输出 ')+number(u.counts.output)+tr(' · 缓存读取 ')+number(u.counts.cache_read)+tr('（缓存不额外计入总量）')+(coverageBrief(u)?' · '+coverageBrief(u):'');else $('usageTotal').removeAttribute('title');
 const coverage=coverageBrief(u);if(coverage)$('usageNote').textContent+=' · '+coverage;if(demoMode)$('usageNote').textContent=tr('模拟 Token 数值 · 不计入你的用量');
 renderDiagnostic();
}
const diagLevels={info:tr('提示'),warning:tr('警告'),error:tr('错误')};
let clearingDiagnostic=false;
function syncDiagOptions(id,keys){
 const el=$(id),old=el.value,previous=[...el.options].map(x=>x.value).slice(2);
 if(previous.join('|')===keys.join('|'))return;
 while(el.options.length>2)el.remove(2);
 for(const key of keys){const option=elem('option',key.slice(0,8));option.value=key;el.append(option);}
 if(![...el.options].some(x=>x.value===old)&&old!=='all'&&old!=='unknown'){const option=elem('option',old.slice(0,8)+tr('（未在当前记录中）'));option.value=old;el.append(option);}
 el.value=old;
}
function renderDiagnostic(){
 const log=current?.diagnostic_log,list=$('diagnosticList');list.replaceChildren();
 const since=$('diagTime').value==='all'?0:Math.max(0,Date.now()-Number($('diagTime').value));
 const view=diagnosticView(log,{level:$('diagLevel').value,module:$('diagModule').value,project:$('diagProject').value,task:$('diagTask').value,since});
 syncDiagOptions('diagProject',view.projects);syncDiagOptions('diagTask',view.tasks);
 $('diagnosticFilterDetails').querySelector('summary').textContent=tr('更多筛选')+(['diagLevel','diagModule','diagTime','diagProject','diagTask'].some(id=>$(id).value!=='all')?tr(' · 已启用'):'');
 exportable=diagnosticExport(view.rows).entries;
 $('exportDiagnostic').disabled=demoMode||exportable.length===0;
 $('clearDiagnostic').disabled=clearingDiagnostic||log?.clear_supported!==true||view.total===0;
 $('logSummary').textContent=Array.isArray(log?.entries)?tr('显示 ')+exportable.length+' / '+view.total+tr(' 条脱敏提示 · 仅内存'):tr('当前采集模式还未提供结构化日志');
 if(!exportable.length){list.append(elem('p',tr('没有符合筛选条件的诊断事件。'),'muted'));return;}
 for(const e of [...exportable].reverse()){
  const detail=(e.module||tr('观察服务'))+' · '+diagLevels[e.level]+(e.project?tr(' · 工作区 ')+e.project:'')+(e.task?tr(' · 任务 ')+e.task:'');
  const abi=e.expected_abi!==undefined?tr('（需要 ABI ')+e.expected_abi+tr('，实际 ')+e.actual_abi+tr('；使用兼容的独立 CLI 运行环境，不更改全局 Node。）'):'';
  const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',humanTime(e.last_ms),'log-time'),elem('strong',tr(e.label)+abi+(e.repeat>1?' ×'+e.repeat:'')),elem('span',detail,'muted'));list.append(row);
 }
}
for(const el of document.querySelectorAll('#diagnosticFilters select'))el.addEventListener('change',renderDiagnostic);
$('clearDiagnostic').addEventListener('click',async()=>{
 if(demoMode||clearingDiagnostic||!confirm(tr('清空当前服务的全部内存诊断记录？不会删除厂商日志或已导出的文件。')))return;
 clearingDiagnostic=true;$('clearDiagnostic').disabled=true;
 try{const r=await apiFetch('/api/diagnostics/clear',{method:'POST',headers:{'X-Graph-Token':token}});if(!r.ok)throw Error();$('diagActionStatus').textContent=tr('已清空。新的诊断事件仍会记录。');}
 catch{$('diagActionStatus').textContent=tr('清空失败，日志未确认删除。');}finally{clearingDiagnostic=false;}
});
$('exportDiagnostic').addEventListener('click',()=>{
 if(demoMode||!exportable.length)return;
 const blob=new Blob([JSON.stringify({retention:'memory_only',entries:exportable},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
 const a=elem('a');a.href=url;a.download='CLI-Graph-diagnostics.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
// A separate opt-in report captures only exact allowlisted metadata; no
// source API call, network submission, or export of the original snapshot.
let reportPreview=null;
$('problemReport').addEventListener('click',()=>{
 if(demoMode)return;
 try{reportPreview=JSON.stringify(makeProblemReport(current,{disconnected:monitorDisconnected}),null,2);$('problemReportPreview').textContent=reportPreview;$('problemReportDownload').disabled=false;$('problemReportDialog').showModal();}
 catch{reportPreview=null;$('problemReportPreview').textContent=tr('无法生成安全报告。');$('problemReportDownload').disabled=true;$('problemReportDialog').showModal();}
});
$('problemReportClose').addEventListener('click',()=>$('problemReportDialog').close());
$('problemReportDialog').addEventListener('close',()=>{reportPreview=null;$('problemReportPreview').textContent='';$('problemReportDownload').disabled=true;});
$('problemReportDownload').addEventListener('click',()=>{
 if(demoMode||!reportPreview)return;
 const blob=new Blob([reportPreview],{type:'application/json'}),url=URL.createObjectURL(blob),a=elem('a');a.href=url;a.download='CLI-Graph-problem-report.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
// Only certified metadata is projected here; OS graph nodes remain separate.
const taskStateNames={dispatched:tr('已分发'),accepted:tr('已接收'),running:tr('执行中'),waiting_approval:tr('等待审批'),completed:tr('已结束（CLI 记录）'),failed:tr('失败'),cancelled:tr('已取消'),interrupted:tr('已中断'),ended_unknown:tr('结束结果未知'),unknown:tr('未知')};
const taskEventNames={dispatched:tr('已分发'),accepted:tr('已接收'),started:tr('任务开始'),step_started:tr('步骤开始'),waiting_approval:tr('等待审批'),resumed:tr('继续执行'),completed:tr('CLI 记录任务结束'),failed:tr('失败'),cancelled:tr('取消'),interrupted:tr('中断'),ended_unknown:tr('任务结束，结果未知'),result_returned:tr('已观察到结果返回')};
const isAnonymousId=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const anon=x=>isAnonymousId(x)?x.slice(0,8):tr('未知');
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
const projectLabel=k=>{const a=projectAliasFor(k);return a?(demoMode?tr(a):a)+' · #'+anon(k):tr('工作区 #')+anon(k);};
function syncProjectAlias(data){
 const panel=$('projectAliasPanel'),editor=$('projectAliasEditor'),scope=$('projectAliasScope'),input=$('projectAliasInput');
 panel.hidden=!data||!!frozenTasks;const selected=$('projectFilter').value,preferences=current?.project_preferences;
 const enabled=preferences?.enabled===true&&data?.project_identity_scope==='device_local'&&data.connection_state==='current'&&!current?.monitor_control?.paused;
 const canEdit=enabled&&isAnonymousId(selected)&&(data.project_bindings||[]).some(x=>x.project_key===selected);
 scope.textContent=preferences?.error?tr('本机别名存储不可用。'):preferences?.enabled?tr('工作区匿名编号仅在此设备持久保存。别名不写入诊断日志。'):tr('默认不保存工作区编号。启用“记住工作区”启动选项后可设置本机别名。');
 editor.hidden=!canEdit;input.disabled=projectAliasBusy;$('projectAliasSave').disabled=!canEdit||projectAliasBusy;$('projectAliasClear').disabled=!canEdit||projectAliasBusy||!projectAliasFor(selected);
 if(projectAliasKey!==(canEdit?selected:null)){projectAliasKey=canEdit?selected:null;input.value=canEdit?projectAliasFor(selected):'';$('projectAliasStatus').textContent='';}
}
async function saveProjectAlias(clear=false){
 const key=projectAliasKey;if(!key||projectAliasBusy)return;
 const alias=clear?null:$('projectAliasInput').value.trim();
 if(alias!==null&&(!alias||[...alias].length>40||/[\p{Cc}\p{Cf}\/\\]/u.test(alias))){$('projectAliasStatus').textContent=tr('请输入 1–40 个字符的普通名称，不要填写路径。');return;}
 projectAliasBusy=true;syncProjectAlias(current?.task_observation);
 try{const r=await apiFetch('/api/projects/alias',{method:'POST',headers:{'X-Graph-Token':token,'Content-Type':'application/json'},body:JSON.stringify({project_key:key,alias}),cache:'no-store'});
  if(!r.ok)throw Error();const next=await r.json();if(current)current={...current,project_preferences:next};if(projectAliasKey===key){$('projectAliasInput').value=alias||'';$('projectAliasStatus').textContent=clear?tr('别名已清除。'):tr('别名已保存到此设备。');}
 }catch{$('projectAliasStatus').textContent=tr('别名未保存，请确认正在实时观察该工作区。');}
 finally{projectAliasBusy=false;renderTasks();}
}
$('projectAliasSave').addEventListener('click',()=>saveProjectAlias());
$('projectAliasClear').addEventListener('click',()=>saveProjectAlias(true));
function syncProjectOptions(data){
 const select=$('projectFilter'),before=select.value,keys=[...new Set((data?.project_bindings||[]).map(x=>x.project_key).filter(x=>isAnonymousId(x)))].sort();
 const desired=['all','unknown',...keys];if([...select.options].map(o=>o.value).join('|')!==desired.join('|')){
  select.replaceChildren();for(const k of desired){const o=elem('option',k==='all'?tr('全部工作区'):k==='unknown'?tr('未分组'):projectLabel(k));o.value=k;select.append(o);}select.value=desired.includes(before)?before:'all';
 }
 for(const option of select.options)if(isAnonymousId(option.value))option.textContent=projectLabel(option.value);
 select.disabled=!!frozenTasks;syncProjectAlias(data);
}
function renderTasks(){
 const data=taskFilteredView(),list=$('taskList'),timeline=$('taskTimeline'),lineage=$('sessionLineage');list.replaceChildren();timeline.replaceChildren();lineage.replaceChildren();lineage.hidden=true;
 const supported=data&&Array.isArray(data.capable_modules)&&data.capable_modules.length>0;
 $('freezeTimeline').disabled=!!frozenTasks||!supported||!Array.isArray(data.timeline)||data.timeline.length===0;
 $('resumeTimeline').disabled=!frozenTasks;$('timelineControls').hidden=!frozenTasks;$('clearTaskFilter').hidden=!selectedTask;
 $('timelineMode').textContent=frozenTasks?tr('历史浏览（采集仍在继续）'):tr('实时观察');
 if(!supported){$('taskSummary').textContent=tr('当前采集模式未接通可信任务事件');badge($('taskConnection'),tr('未知'),'neutral');list.append(elem('p',tr('进程仍可观察，但暂不能确认它们在执行哪个任务。'),'muted'));timeline.append(elem('p',tr('没有可核实的任务记录。'),'muted'));syncProjectOptions(null);return;}
 if(frozenTasks){const at=frozenTasks.times[Number($('timelineSlider').value)];$('timelineAt').textContent=humanTime(at);}
 syncProjectOptions(data);
 const project=frozenTasks?'all':$('projectFilter').value,status=$('taskStateFilter').value;
 const tasks=(data.tasks||[]).filter(t=>Object.hasOwn(taskStateNames,t.state)&&isAnonymousId(t.task_key)&&isAnonymousId(t.session_key)&&(project==='all'||(project==='unknown'?t.project_keys?.length!==1:t.project_keys?.length===1&&t.project_keys[0]===project))&&(status==='all'||t.state===status));
 const ids=new Set(tasks.map(t=>t.harness+':'+t.session_key+':'+t.task_key));
 $('taskSummary').textContent=(data.tasks?.length||0)+tr(' 个有记录的任务 · ')+(data.truncated?tr('部分历史记录已达到保留上限'):tr('仅显示已核实的生命周期事件'))+(data.connection_state==='stale'?tr(' · 连接中断，显示上次记录'):data.connection_state==='partial'?tr(' · 部分模块采集不可用，其他模块仍在更新'):'');
 badge($('taskConnection'),frozenTasks?tr('历史浏览'):data.connection_state==='stale'?tr('连接中断'):data.connection_state==='partial'?tr('部分可见'):data.tasks?.length?tr('已核实记录'):tr('暂无记录'),frozenTasks?'replay':data.connection_state==='stale'?'unavailable':data.connection_state==='partial'?'degraded':data.tasks?.length?'ready':'neutral');
 if(demoMode){$('taskSummary').textContent=tasks.length+tr(' 个模拟任务 · 仅供体验');badge($('taskConnection'),tr('模拟记录'),'replay');}
 if(!tasks.length)list.append(elem('p',tr('没有符合当前筛选条件的任务记录。'),'muted'));
 const visibleTasks=tasks.slice(0,120);if(selectedTask&&!visibleTasks.some(t=>t.harness+':'+t.session_key+':'+t.task_key===selectedTask)){const chosen=tasks.find(t=>t.harness+':'+t.session_key+':'+t.task_key===selectedTask);if(chosen)visibleTasks.unshift(chosen);}
 for(const t of visibleTasks){
  const id=t.harness+':'+t.session_key+':'+t.task_key,card=elem('button',undefined,'task-card'+(selectedTask===id?' selected':''));card.type='button';card.dataset.taskRef='runtime:'+id;
  card.append(elem('strong',(names[t.harness]||tr('工具'))+tr(' · 任务 ')+anon(t.task_key)),elem('span',(data.connection_state==='stale'||t.freshness==='stale'?tr('上次记录：'):t.freshness==='recent_record'?tr('近期记录：'):'')+taskStateNames[t.state],'task-state '+t.state),elem('small',(t.project_keys?.length?t.project_keys.map(projectLabel).join(' / '):tr('未分组'))+' · '+humanTime(t.last_ms)));
  const taskUsage=!frozenTasks&&(current?.usage_summary?.by_task||[]).find(x=>x.key===id);
  if(taskUsage)card.append(elem('small',(current?.usage_summary?.state==='stale'?tr('上次观察：'):tr('已匹配用量：'))+number(taskUsage.known_token_sum)+tr(' Token（部分）')));
  const span=observedTaskSpan(t);if(span!==null)card.append(elem('small',tr('记录跨度：')+formatSpan(span),'muted'));
  if(t.missing_start||t.conflict)card.append(elem('small',t.conflict?tr('记录存在冲突，不猜测状态'):tr('开始记录未读取到，状态仅来自已观察事件'),'muted'));
  card.addEventListener('click',()=>{selectedTask=selectedTask===id?null:id;if(selectedTask)$('taskTimelineDetails').open=true;renderTasks();});list.append(card);
 }
 const events=(data.timeline||[]).filter(e=>Object.hasOwn(taskEventNames,e.kind)&&ids.has(e.harness+':'+e.session_key+':'+e.task_key)&&(!selectedTask||selectedTask===e.harness+':'+e.session_key+':'+e.task_key)).slice(-100);
 if(!events.length)timeline.append(elem('p',tr('没有符合筛选条件的事件。'),'muted'));
 for(const e of [...events].reverse()){const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',humanTime(e.occurred_at_ms),'log-time'),elem('strong',taskEventNames[e.kind]),elem('span',(names[e.harness]||tr('工具'))+' · '+anon(e.task_key),'muted'));timeline.append(row);}
 const links=data.session_links||[];if(links.length&&!frozenTasks){lineage.hidden=false;lineage.append(elem('h3',tr('已核实的父子会话关系（非任务传输）')));for(const l of links.slice(0,30))lineage.append(elem('p',(names[l.harness]||tr('工具'))+' · '+anon(l.parent_session_key)+' → '+anon(l.child_session_key),'muted'));}
}
$('freezeTimeline').addEventListener('click',()=>{
 $('taskTimelineDetails').open=true;const data=current?.task_observation;if(!data?.timeline?.length)return;
 const times=[...new Set(data.timeline.map(x=>x.occurred_at_ms))].sort((a,b)=>a-b);
 frozenTasks={data:structuredClone(data),times,observations:sessionIds(),enabled:current?.monitor_mode?.mode==='detailed'?[...current.monitor_mode.session_modules]:(current.module_catalog||[]).filter(m=>m.enabled).map(m=>m.id)};
 const slider=$('timelineSlider');slider.max=String(times.length-1);slider.value=slider.max;slider.disabled=!projectTaskSnapshot;ensureTaskProjection().then(()=>{if(frozenTasks)slider.disabled=!projectTaskSnapshot;});renderTasks();renderReceiptFlow();renderReceipts();
});
$('resumeTimeline').addEventListener('click',()=>{frozenTasks=null;selectedTask=null;renderTasks();renderReceiptFlow();renderReceipts();});
$('timelineSlider').addEventListener('input',()=>renderTasks());
$('projectFilter').addEventListener('change',()=>{selectedTask=null;renderTasks();});
$('taskStateFilter').addEventListener('change',()=>{selectedTask=null;renderTasks();});
$('clearTaskFilter').addEventListener('click',()=>{selectedTask=null;renderTasks();});
let notificationGate=null,notificationLabels=null,receiptNotificationLabels=null,activeNotice=null,notifyBusy=false,monitorBusy=false;
function updateMonitorButton(){
 const c=current?.monitor_control,b=$('pauseMonitoring');b.disabled=monitorBusy||monitorScopeBusy||monitorDisconnected||c?.supported!==true||current?.consumer?.started===false;b.textContent=c?.paused?tr('恢复监控'):tr('暂停监控');b.title=c?.supported?tr('暂停会停止本程序采集，不会关闭你的 CLI'):tr('当前观察模式暂不支持暂停');
}
$('pauseMonitoring').addEventListener('click',async()=>{
 const c=current?.monitor_control;if(c?.supported!==true||monitorBusy||monitorScopeBusy||monitorDisconnected||current?.consumer?.started===false)return;monitorBusy=true;updateMonitorButton();
 try{const action=c.paused?'resume':'pause';const r=await apiFetch('/api/monitor/'+action,{method:'POST',headers:{'X-Graph-Token':token},cache:'no-store'});if(!r.ok)throw Error('monitor control failed');const next=await r.json();current={...current,monitor_control:next};updateMonitorButton();renderReceiptFlow();renderReceipts();$('notice').textContent=next.paused?tr('监控已暂停，正在运行的 CLI 不会被关闭。'):tr('正在重新检测工具，暂停期间不补造退出记录。');}
 catch{$('notice').textContent=tr('监控操作未确认，请稍后查看连接状态。');}
 finally{monitorBusy=false;updateMonitorButton();}
});
const notificationTaskRef=t=>t&&Object.hasOwn(names,t.harness)&&isAnonymousId(t.session_key)&&isAnonymousId(t.task_key)?'runtime:'+t.harness+':'+t.session_key+':'+t.task_key:null;
function notificationOptions(select,rows,allText){
 const prior=select.value||'all',before=select.selectedOptions[0]?.textContent||'';
 const desired=[['all',allText],...rows];
 // A disappeared selection must not silently broaden to all tasks/projects.
 if(prior!=='all'&&!desired.some(x=>x[0]===prior)){const suffix=tr('（当前不可见）');desired.push([prior,before.endsWith(suffix)?before:before+suffix]);}
 const key=JSON.stringify(desired),old=JSON.stringify([...select.options].map(x=>[x.value,x.textContent]));
 if(key!==old){select.replaceChildren();for(const [v,label] of desired){const o=elem('option',label);o.value=v;select.append(o);}select.value=prior;}
}
function syncNotificationOptions(){
 const runtime=current?.task_observation,receipts=current?.task_receipts;
 const mods=new Set([...(current?.module_catalog||[]).filter(x=>x.enabled).map(x=>x.id),...(runtime?.capable_modules||[]),...(receipts?.tasks||[]).flatMap(t=>[t.from,t.to])]);
 notificationOptions($('notifyModule'),[...mods].filter(m=>Object.hasOwn(receiptNames,m)).sort().map(m=>[m,receiptNames[m]]),tr('全部工具'));
 const projects=[...new Set((runtime?.project_bindings||[]).map(x=>x.project_key).filter(k=>isAnonymousId(k)))].sort();
 notificationOptions($('notifyProject'),projects.map(k=>[k,projectLabel(k)]),tr('全部工作区'));
 const taskRows=(runtime?.tasks||[]).slice(0,200).map(t=>[notificationTaskRef(t),(names[t.harness]||tr('工具'))+' · '+anon(t.task_key)]).filter(x=>x[0]);
 for(const t of (receipts?.tasks||[]).slice(0,128))if(isAnonymousId(t.task_key)&&Object.hasOwn(receiptNames,t.to))taskRows.push(['receipt:'+t.task_key,tr('编排器回执 · ')+receiptNames[t.to]+' · '+anon(t.task_key)]);
 const unique=[...new Map(taskRows).entries()];
 notificationOptions($('notifyTask'),unique,tr('全部任务'));
}
function timeMinute(s){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))return null;const [h,m]=s.split(':').map(Number);return h*60+m;}
function applyNotificationSettings(){
 if(!notificationGate)return true;
 const hours=$('notifyQuietHours').checked,start=timeMinute($('notifyQuietStart').value),end=timeMinute($('notifyQuietEnd').value);
 if(hours&&(start===null||end===null||start===end)){notificationGate.setQuiet(true);closeNotice();$('notifySettingsStatus').textContent=tr('请选择不同的有效开始与结束时间；修正前保持勿扰。');return false;}
 try{
  const val=id=>$(id).value==='all'?null:$(id).value;
  notificationGate.setScope({module:val('notifyModule'),projectKey:val('notifyProject'),taskRef:val('notifyTask')});
  notificationGate.setTopics([...document.querySelectorAll('.notify-topic:checked')].map(e=>e.value));
  notificationGate.setQuiet($('notifyQuiet').checked);notificationGate.setQuietHours(hours?{start,end}:null);
  $('notifySettingsStatus').textContent=tr('范围已应用 · 本机时间 · 不补发旧事件');return true;
 }catch{notificationGate.setQuiet(true);closeNotice();$('notifySettingsStatus').textContent=tr('通知范围暂不可用，请重新选择；修正前保持勿扰。');return false;}
}
for(const e of document.querySelectorAll('#notifySettings select,#notifySettings input'))e.addEventListener('change',applyNotificationSettings);
function closeNotice(){if(activeNotice){activeNotice.onclick=null;try{activeNotice.close();}catch{}activeNotice=null;}}
$('notifyToggle').addEventListener('click',async()=>{
 if(demoMode||notifyBusy)return;
 if(notificationGate?.enabled){notificationGate.setEnabled(false);closeNotice();$('notifyToggle').textContent=tr('本机通知：关闭');$('notifyQuiet').disabled=true;$('notifyStatus').textContent=tr('页面开启时可用 · 默认关闭');return;}
 if(!('Notification' in window)){ $('notifyStatus').textContent=tr('此浏览器不支持本机通知。');return; }
 const epoch=monitorScopeEpoch;notifyBusy=true;$('notifyToggle').disabled=true;
 try{
  const p=Notification.permission==='granted'?'granted':await Notification.requestPermission();if(p!=='granted'){ $('notifyStatus').textContent=tr('未获得通知权限，保持关闭。');return; }
  const mod=await import('/notification-gate.mjs');if(epoch!==monitorScopeEpoch)return;notificationGate=new mod.NotificationGate();notificationLabels=mod.notificationLabel;receiptNotificationLabels=mod.receiptNotificationLabel;
  syncNotificationOptions();if(!applyNotificationSettings())return;
  notificationGate.setEnabled(true);$('notifyToggle').textContent=tr('本机通知：开启');$('notifyQuiet').disabled=false;$('notifyStatus').textContent=tr('只提醒新事件，点击通知查看任务或诊断。');observeNotifications();
 }catch{$('notifyStatus').textContent=tr('此观察模式无法开启本机通知。');}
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
  (card||$('taskTimeline')).scrollIntoView({block:'center'});if(!exists)$('notifyStatus').textContent=tr('该任务已不在当前观察窗口，已定位到实时记录。');
 }else if(group.source==='receipt'&&typeof ref==='string'&&ref.startsWith('receipt:')){
  const key=ref.slice(8),exists=(current?.task_receipts?.tasks||[]).some(t=>t.task_key===key);
  receiptReplay=null;selectedReceipt=exists?key:null;$('receiptEventDetails').open=true;renderReceipts();const row=[...$('receiptList').querySelectorAll('[data-task-ref]')].find(x=>x.dataset.taskRef===ref);
  (row||$('receiptPanel')).scrollIntoView({block:'center'});if(!exists)$('notifyStatus').textContent=tr('该回执已不在当前观察窗口。');
 }else {$('taskTimelineDetails').open=true;$('taskTimeline').scrollIntoView({block:'start'});}
}
function observeNotifications(connectionLost=false){
 if(demoMode||!notificationGate?.enabled)return;
 if(Notification.permission!=='granted'){notificationGate.setEnabled(false);closeNotice();$('notifyToggle').textContent=tr('本机通知：关闭');$('notifyQuiet').disabled=true;return;}
 if(current?.monitor_control?.paused)closeNotice();
 const groups=notificationGate.ingest({mode:current?.mode,paused:current?.monitor_control?.paused===true,taskObservation:current?.task_observation,taskReceipts:current?.task_receipts,processHealth:current?.process_streams?.[0]?.health,connectionLost,now:Date.now(),generation:current?.monitor_control?.generation??0});
 if(!groups.length)return;
 const count=groups.reduce((sum,x)=>sum+x.count,0),body=groups.slice(0,3).map(x=>x.source==='connection'?tr(notificationLabels.connection):(receiptNames[x.harness]||tr('工具'))+' · '+tr(x.source==='receipt'?receiptNotificationLabels[x.kind]:notificationLabels[x.kind])+(x.count>1?' ×'+x.count:'')).join('；')+(groups.length>3?tr('；另有 ')+(groups.length-3)+tr(' 组'):'');
 const target=[...groups].filter(x=>x.focus_ref).sort((a,b)=>b.focus_ms-a.focus_ms)[0]||groups[0];
 try{closeNotice();const notice=new Notification(count===1?tr('CLI Graph 状态提醒'):'CLI Graph · '+count+tr(' 项状态更新'),{body,tag:'cli-graph-task-update'});activeNotice=notice;notice.onclick=()=>{try{locateNotification(target);}finally{closeNotice();}};}catch{$('notifyStatus').textContent=tr('本机通知暂不可用，仍可在图谱查看记录。');}
}
const officialCliLinks={codex:'https://github.com/openai/codex#quickstart',dsh:'https://github.com/deepseek-ai/deepseek-harness','kimi-code':'https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html','minimax-code':'https://github.com/MiniMax-AI/minimax-code/blob/main/docs/installation.md'};
function authHelp(id){
 const g=authenticationGuide(id);if(!g)return null;
 const box=elem('div',undefined,'auth-help');box.dataset.cli=id;
 box.append(elem('small',tr('账号配置：未核实'),'muted'),elem('p',tr(g.account)),elem('p',tr(g.key)),elem('p',tr(g.check)),elem('small',tr('请只在官方 CLI 或官方页面填写密钥。CLI Graph 不读取、不保存、也不测试密钥。'),'muted'));
 const link=elem('a',tr('官方登录与密钥帮助'),'consumer-help');link.href=g.url;link.target='_blank';link.rel='noopener noreferrer';box.append(link);return box;
}
let previousCliHelpKey='';
function renderCliHelp(){
 if(demoMode){const holder=$('cliHelpList');if(holder.dataset.demo==='yes')return;holder.dataset.demo='yes';holder.replaceChildren();$('cliHelpSummary').textContent=tr('仅展示扩展示例，不检测或安装任何工具');for(const name of Object.values(names)){const c=elem('div',undefined,'cli-help-card');c.append(elem('strong',name),elem('small',tr('示例观测组件 · 不代表本机安装状态'),'muted'));holder.append(c);}return;}
 const holder=$('cliHelpList'),data=current?.cli_help,key=JSON.stringify([data,current?.module_catalog]);if(key===previousCliHelpKey)return;previousCliHelpKey=key;const expanded=new Set([...holder.querySelectorAll('.cli-advanced[open]')].map(n=>n.dataset.cli));holder.replaceChildren();
 if(!Array.isArray(data?.clis)){ $('cliHelpSummary').textContent=tr('当前观察模式未提供安装检查');holder.append(elem('p',tr('可以从官方文档安装相应 CLI。'),'muted'));return; }
 const moduleStatus=new Map((current.module_catalog||[]).map(m=>[m.id,m]));
 $('cliHelpSummary').textContent=tr('已找到 ')+data.clis.filter(c=>c.launcher_status==='launcher_found_version_unverified').length+tr(' 个启动器 · 版本需单独核对');
 for(const c of data.clis.filter(x=>Object.hasOwn(officialCliLinks,x.id))){
  const card=elem('div',undefined,'cli-help-card'),name=names[c.id]||c.id,title=elem('strong',name+' CLI'),status=elem('span',c.launcher_status==='launcher_found_version_unverified'?tr('找到启动器，版本未核实'):tr('未在 PATH 中找到启动器'),'muted');
  card.append(title,status);const mod=moduleStatus.get(c.id);
  if(mod)card.append(elem('small',mod.kind==='builtin'?(mod.enabled?tr('内置功能模块'):tr('内置功能模块 · 未启用')):({enabled_installed:tr('DLC 已安装并启用'),installed_disabled:tr('DLC 已安装 · 未启用'),not_installed:tr('可选 DLC · 未安装'),incompatible_platform:tr('DLC 此平台暂不兼容'),corrupt_or_unsafe:tr('DLC 文件损坏或不安全'),enabled_development:tr('开发模式已启用'),not_enabled:tr('可选 DLC · 当前未启用')}[mod.status]||tr('可选 DLC · 状态未知'))));
  if(mod?.session_module_status){const statusText={enabled_verified:tr('会话采集：已核验并启用'),not_requested:tr('会话采集：未启用（需单独选择）'),not_installed:tr('会话采集：尚未安装独立模块'),corrupt_or_unsafe:tr('会话采集：模块校验失败，未执行'),incompatible_platform:tr('会话采集：本平台不兼容'),starting:tr('会话采集：正在检查')};card.append(elem('small',statusText[mod.session_module_status]||tr('会话采集：状态未知')));}
  const link=elem('a',tr('官方获取与安装说明'),'button-link');link.href=officialCliLinks[c.id];link.target='_blank';link.rel='noopener noreferrer';card.append(link);
  const advanced=elem('details',undefined,'disclosure cli-advanced');advanced.dataset.cli=c.id;advanced.open=expanded.has(c.id);advanced.append(elem('summary',tr('手动安装与版本检查')));const help=typeof c.note==='string'?c.note:'';if(help)advanced.append(elem('p',help,'caption'));
  const command=({codex:'codex --version',dsh:'dsh --version','kimi-code':'kimi --version','minimax-code':'mcode --version'})[c.id];if(command){const line=elem('code',command,'cli-verify');advanced.append(line);}
  const download=elem('small',tr('仅下载官方 npm 压缩包（不自动安装）'),'muted');const versionField=elem('input');versionField.placeholder=tr('准确版本，如 1.2.3');versionField.setAttribute('aria-label',tr('准确版本'));versionField.maxLength=84;
  const copy=elem('button',tr('复制下载命令'));copy.type='button';const downloadStatus=elem('small',tr('先在官方网站选择版本；确认后在 CLI Graph 目录终端运行。'),'caption');
  copy.addEventListener('click',async()=>{const v=versionField.value.trim();if(!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-[0-9A-Za-z][0-9A-Za-z.-]{0,63})?$/.test(v)){downloadStatus.textContent=tr('请输入官方提供的准确版本号。');return;}const cmd='node scripts/cli-download.mjs download '+c.id+' '+v+' --confirm';try{await navigator.clipboard.writeText(cmd);downloadStatus.textContent=tr('已复制。运行命令前请确认版本与下载操作；不会安装。');}catch{downloadStatus.textContent=cmd;}});
  const line=elem('div',undefined,'cli-download-line');line.append(versionField,copy);advanced.append(download,line,downloadStatus);card.append(advanced);const auth=authHelp(c.id);if(auth){const disclosure=elem('details',undefined,'disclosure cli-auth');disclosure.append(elem('summary',tr('账号与密钥')),auth);card.append(disclosure);}holder.append(card);
 }
}
const receiptNames={...names,'local-controller':tr('本机编排器'),'local-worker':tr('本机工作进程')};
const receiptKinds={dispatched:tr('任务已发送'),accepted:tr('任务已接收'),started:tr('开始执行'),waiting_approval:tr('等待审批'),approved:tr('已批准（回执）'),denied:tr('已拒绝（回执）'),completed:tr('执行方报告完成'),failed:tr('执行方报告失败'),cancelled:tr('已取消'),result_returned:tr('已返回结果')};
let receiptFlowKey='';
function currentReceiptView(disconnected=false){return receiptFlowView(current?.task_receipts,{paused:current?.monitor_control?.paused===true,disconnected:monitorDisconnected||disconnected,replay:current?.mode==='replay_capture'||!!frozenTasks,demo:demoMode});}
function receiptStatus(t){return receiptKinds[t.state]+(!t.accepted?tr(' · 接收未核实'):'')+(t.failed&&t.state==='result_returned'?tr(' · 执行方报告失败或拒绝'):'')+(t.quiet?tr(' · 最近5分钟无新回执'):'');}
function focusReceipt(t){if(!t)return;receiptReplay=null;selectedReceipt=t.task_key;activatePage('tasks');$('receiptEventDetails').open=true;renderReceipts();$('receiptPanel').scrollIntoView({block:'start'});}
let attentionKey='';
function currentAttention(v=currentReceiptView()){return attentionView(current,v,{paused:current?.monitor_control?.paused===true,disconnected:monitorDisconnected,historical:current?.mode==='replay_capture'||!!frozenTasks,demo:demoMode});}
function chooseAttention(row){if(!row)return;if(row.source==='receipt')focusReceipt({task_key:row.task_key});else locateNotification(row);}
function receiptAttention(v){
 const rows=currentAttention(v),b=$('receiptAttention'),count=rows.length,queue=$('attentionQueue');
 b.hidden=!count;$('receiptAttentionCount').textContent=String(count);b.title=count?tr('需要关注的记录')+' · '+count:tr('需要关注的记录');b.setAttribute('aria-label',b.title);queue.hidden=!count;if(!count)queue.open=false;
 textOf($('attentionQueueCount'),count+' · '+tr('按审批、失败、连接、最后活动排序'));
 const key=JSON.stringify(rows);if(key===attentionKey)return;attentionKey=key;
 const holder=$('attentionQueueRows'),focused=holder.contains(document.activeElement)?document.activeElement.dataset.attentionKey:null;holder.replaceChildren();
 const labels={approval:tr('等待审批记录'),failure:tr('近期失败记录'),connection:tr('采集连接异常'),quiet:tr('最近5分钟无新记录')};
 for(const row of rows.slice(0,100)){
  const label=labels[row.kind],source=row.source==='receipt'?tr('编排器回执'):row.source==='runtime'?tr('CLI 记录'):tr('观察服务');
  const item=elem('button',undefined,'attention-row');item.type='button';item.dataset.attentionKey=row.key;item.dataset.kind=row.kind;item.dataset.source=row.source;
  item.append(elem('strong',label),elem('span',source+(row.harness?' · '+(receiptNames[row.harness]||tr('工具')):'')+(row.task_key?' · '+anon(row.task_key):'')),elem('small',row.last_ms===null?tr('查看诊断'):tr('最后活动：')+humanTime(row.last_ms)));
  item.addEventListener('click',()=>chooseAttention(row));holder.append(item);
 }
 if(rows.length>100)holder.append(elem('p',tr('仅显示优先级最高的 100 项。'),'caption'));
 if(focused)[...holder.children].find(x=>x.dataset.attentionKey===focused)?.focus({preventScroll:true});
}
$('receiptAttention').addEventListener('click',()=>{const row=currentAttention()[0];if(row){$('attentionQueue').open=true;chooseAttention(row);}});
function renderReceiptFlow(){
 const panel=$('receiptFlowPanel'),holder=$('receiptFlowRows');
 const v=currentReceiptView();receiptAttention(v);
 const visible=v.available&&(v.confirmed+v.unconfirmed+v.invalid)>0;
 panel.hidden=!visible;if(!visible){panel.open=false;receiptFlowKey='';holder.replaceChildren();return;}
 $('receiptFlowSummary').textContent=(demoMode?tr('模拟')+(locale==='en'?' · ':''):'')+tr('任务回执 · 已核对接收 ')+v.confirmed+(v.unconfirmed?tr(' · 未核实接收 ')+v.unconfirmed:'')+(v.active?'':tr(' · 非实时'));
 const key=JSON.stringify(v);if(key===receiptFlowKey)return;receiptFlowKey=key;
 const focused=document.activeElement?.dataset?.flowPair;holder.replaceChildren();
 if(v.unconfirmed)holder.append(elem('p',v.unconfirmed+tr(' 项任务暂无匹配的接收回执，不绘制传递连线。'),'muted receipt-flow-unconfirmed'));
 if(v.invalid)holder.append(elem('p',v.invalid+tr(' 项回执序列不完整或冲突，未显示关系。'),'muted'));
 for(const p of v.pairs){
  const b=elem('button',undefined,'receipt-flow-row');b.type='button';b.dataset.flowPair=p.id;b.dataset.motion=p.motion||'none';b.setAttribute('aria-label',receiptNames[p.from]+tr(' 到 ')+receiptNames[p.to]+tr(' 的任务回执，')+p.count+tr(' 项，优先查看需要关注的任务'));
  const chain=elem('span',undefined,'receipt-chain'),start=elem('strong',receiptNames[p.from],'receipt-node'),end=elem('strong',receiptNames[p.to],'receipt-node');
  const reverse=p.motion==='return',edge=elem('span',undefined,'receipt-edge'+(reverse?' reverse':'')+(p.motion?' moving':''));edge.append(elem('span',reverse?'←':'→','receipt-arrow'));chain.append(start,edge,end);
  const meta=elem('small',p.count+tr(' 项 · ')+p.working+tr(' 进行中 · ')+p.waiting+tr(' 等待审批 · ')+p.ended+tr(' 已结束')+(p.returned?' · '+p.returned+tr(' 已报告返回'):'')+(p.motion==='return'?tr(' · 新结果回执'):p.motion==='outbound'?tr(' · 新接收回执'):'')+tr(' · 优先查看：')+receiptStatus(p.target),'muted');
  b.append(chain,meta);b.addEventListener('click',()=>focusReceipt(p.target));holder.append(b);
 }
 if(focused)[...holder.querySelectorAll('[data-flow-pair]')].find(x=>x.dataset.flowPair===focused)?.focus({preventScroll:true});
}
let receiptMapKey='',receiptReplay=null;
function renderReceiptMap(view){
 if($('page-tasks').hidden)return;
 const model=receiptMap(view),svg=$('receiptMapSvg'),holder=$('receiptMapPairs');
 const state=demoMode?tr('模拟回执'):!view.available?tr('未启用'):view.active?tr('已启用'):tr('非实时记录');
 textOf($('receiptMapState'),state);textOf($('receiptMapNote'),tr('已核对接收：')+view.confirmed+' · '+tr('未核实接收：')+view.unconfirmed+' · '+tr('证据不完整：')+view.invalid);
 $('receiptMapBody').hidden=!model.edges.length;$('receiptMapEmpty').hidden=model.edges.length>0;
 const key=JSON.stringify(model);if(key===receiptMapKey)return;receiptMapKey=key;
 const focused=document.activeElement?.dataset?.mapPair,scroll=$('receiptMapScroll').scrollLeft;
 svg.replaceChildren();holder.replaceChildren();attr(svg,'width',model.width);attr(svg,'height',model.height);attr(svg,'viewBox','0 0 '+model.width+' '+model.height);
 const def=svgElement('defs'),arrow=svgElement('marker',{id:'receipt-map-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto'});
 arrow.append(svgElement('path',{d:'M0 0 L10 5 L0 10z',class:'receipt-map-arrow'}));def.append(arrow);svg.append(def);
 for(const p of model.edges){
  const group=svgElement('g',{class:'receipt-map-edge'+(p.waiting?' waiting':p.target.failed?' failed':''),tabindex:0,role:'button','aria-label':receiptNames[p.from]+' → '+receiptNames[p.to]+' · '+tr('任务')+' '+p.count, 'data-map-pair':p.id,'data-motion':p.motion||'none'});
  group.append(svgElement('path',{d:p.path,class:'receipt-map-line','marker-end':'url(#receipt-map-arrow)'}));
  if(p.motion)group.append(svgElement('path',{d:p.path,class:'receipt-map-travel '+p.motion,'aria-hidden':'true'}));
  group.append(svgElement('path',{d:p.path,class:'receipt-map-hit'}));group.addEventListener('click',()=>focusReceipt(p.target));group.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();focusReceipt(p.target);}});svg.append(group);
  const b=elem('button',receiptNames[p.from]+' → '+receiptNames[p.to]+' · '+tr('任务')+' '+p.count+' · '+receiptStatus(p.target),'receipt-map-pair');b.type='button';b.dataset.mapPair=p.id;b.addEventListener('click',()=>focusReceipt(p.target));holder.append(b);
 }
 for(const a of model.nodes){const g=svgElement('g',{class:'receipt-map-actor','data-actor':a.id});g.append(svgElement('rect',{x:a.x-model.actorWidth/2,y:a.y-model.actorHeight/2,width:model.actorWidth,height:model.actorHeight,rx:9}),svgElement('text',{x:a.x,y:a.y+4,'text-anchor':'middle'},receiptNames[a.id]));svg.append(g);}
 $('receiptMapScroll').scrollLeft=scroll;if(focused)[...svg.querySelectorAll('[data-map-pair]'),...holder.children].find(el=>el.dataset.mapPair===focused)?.focus({preventScroll:true});
}
function renderReceipts(disconnected=false){
 const data=current?.task_receipts,list=$('receiptList'),events=$('receiptEvents');list.replaceChildren();events.replaceChildren();$('clearReceiptFilter').hidden=!selectedReceipt;
 const view=currentReceiptView(disconnected),active=view.active;receiptAttention(view);renderReceiptMap(view);
 const selectedRow=view.rows.find(t=>t.task_key===selectedReceipt);if(!selectedRow||receiptReplay?.key!==selectedReceipt)receiptReplay=null;
 // Drop replay if the validated chain was reset or replaced; a longer chain may
 // extend the live record without changing the frozen replay prefix.
 if(receiptReplay&&!receiptReplay.trace.every((e,i)=>JSON.stringify(e)===JSON.stringify(selectedRow.trace[i])))receiptReplay=null;
 $('receiptReplayControls').hidden=!selectedRow;$('receiptReplayStart').hidden=!!receiptReplay;$('receiptReplayEnd').hidden=!receiptReplay;$('receiptReplayStepLabel').hidden=!receiptReplay;$('receiptReplayNote').hidden=!receiptReplay;
 badge($('receiptState'),demoMode?tr('模拟回执'):(disconnected||monitorDisconnected)?tr('连接中断'):current?.monitor_control?.paused||data?.state==='paused'?tr('已暂停'):(frozenTasks||current?.mode==='replay_capture')&&view.available?tr('历史浏览'):active?tr('已启用'):tr('未启用'),active?'ready':'neutral');
 $('receiptSummary').textContent=demoMode?tr('合成的示例任务，不代表本机编排器、模型或真实任务。'):view.available||disconnected||monitorDisconnected?tr('仅显示经本机授权编排器报告的回执；命令包装的结束表示进程退出结果，不等同模型任务成功。图谱不会执行或批准任务。')+(data?.at_capacity?tr(' 本次记录已达上限。'):''):tr('等待明确的编排器回执；不从启动关系猜测任务');
 if(!view.rows.length){list.append(elem('p',view.invalid?tr('回执证据不完整或存在冲突，未展示任务关系。'):active?tr('正在等待明确的任务分发回执。'):tr('启动时选择 --receipts 才会接收本机编排器回执。'),'muted'));events.append(elem('p',tr('暂无可核实回执。'),'muted'));return;}
 $('clearReceiptFilter').hidden=!selectedReceipt;
 const visible=view.rows.slice(0,100);if(selectedReceipt&&!visible.some(t=>t.task_key===selectedReceipt)){const chosen=view.rows.find(t=>t.task_key===selectedReceipt);if(chosen)visible.push(chosen);}
 if(view.invalid)list.append(elem('p',view.invalid+tr(' 项回执证据不完整，未展示任务关系。'),'muted'));
 for(const t of visible){
  if(!Object.hasOwn(receiptNames,t.from)||!Object.hasOwn(receiptNames,t.to)||!Object.hasOwn(receiptKinds,t.state))continue;
  const row=elem('div',undefined,'receipt-row'+(selectedReceipt===t.task_key?' selected':''));row.dataset.taskRef='receipt:'+t.task_key;row.dataset.priority=String(t.priority);row.dataset.motion=t.motion||'none';const chain=elem('div',undefined,'receipt-chain');
  const start=elem('strong',receiptNames[t.from],'receipt-node'),end=elem('strong',receiptNames[t.to],'receipt-node');
  const returned=t.returned,edge=elem('div',undefined,'receipt-edge'+(returned?' reverse':'')+(!t.accepted?' unconfirmed':'')+(t.motion?' moving':''));
  edge.append(elem('span',!t.accepted?'?':returned?'←':'→','receipt-arrow'));chain.append(start,edge,end);
  row.append(chain,elem('small',tr('任务 ')+anon(t.task_key)+' · '+receiptStatus(t)+tr(' · 最后回执 ')+humanTime(t.last_ms)+(observedReceiptSpan(t.trace)===null?'':' · '+tr('回执跨度：')+formatSpan(observedReceiptSpan(t.trace))),'muted receipt-status'));row.tabIndex=0;row.setAttribute('role','button');row.setAttribute('aria-label',tr('查看任务 ')+anon(t.task_key)+tr(' 的传递记录'));const select=()=>{receiptReplay=null;selectedReceipt=t.task_key;$('receiptEventDetails').open=true;renderReceipts();};row.addEventListener('click',select);row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}});list.append(row);
 }
 const step=$('receiptReplayStep');if(receiptReplay){step.max=String(receiptReplay.trace.length);step.value=String(receiptReplay.step);const event=receiptReplay.trace[receiptReplay.step-1];textOf($('receiptReplayAt'),receiptReplay.step+'/'+receiptReplay.trace.length+' · '+receiptKinds[event.kind]+' · '+humanTime(event.received_at_ms));}
 const verifiedEvents=receiptReplay?receiptReplay.trace.slice(0,receiptReplay.step):selectedReceipt?(selectedRow?.trace||[]):view.rows.flatMap(t=>t.trace).sort((a,b)=>b.received_at_ms-a.received_at_ms||b.sequence-a.sequence);
 for(const e of (selectedReceipt?verifiedEvents.slice(-80):verifiedEvents.slice(0,80))){
  if(!Object.hasOwn(receiptNames,e.actor)||!Object.hasOwn(receiptKinds,e.kind))continue;
  const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',humanTime(e.received_at_ms),'log-time'),elem('strong',receiptKinds[e.kind]),elem('span',receiptNames[e.actor]+' · #'+e.sequence+' · '+anon(e.task_key),'muted'));events.append(row);
 }
}
$('clearReceiptFilter').addEventListener('click',()=>{receiptReplay=null;selectedReceipt=null;renderReceipts();});
$('receiptReplayStart').addEventListener('click',()=>{const row=currentReceiptView().rows.find(t=>t.task_key===selectedReceipt);if(!row?.trace.length)return;receiptReplay={key:row.task_key,trace:row.trace.map(e=>({...e})),step:1};renderReceipts();});
$('receiptReplayStep').addEventListener('input',()=>{if(!receiptReplay)return;receiptReplay.step=Math.max(1,Math.min(receiptReplay.trace.length,Number($('receiptReplayStep').value)||1));renderReceipts();});
$('receiptReplayEnd').addEventListener('click',()=>{receiptReplay=null;renderReceipts();});
// Historical archive is deliberately separate from current graph/tasks and notification input.
let archivePreview=null,archiveBusy=false,archiveExportRows=[];
const archiveSources={runtime_metadata:tr('CLI 记录'),orchestrator_report:tr('编排器回执'),diagnostic:tr('诊断')};
function archiveRecordLabel(r){if(r.source==='runtime_metadata')return taskEventNames[r.kind];
 if(r.source==='orchestrator_report')return receiptKinds[r.kind];
 if(r.source==='diagnostic'){const v=diagnosticView({entries:[{code:r.kind,level:'info',last_ms:r.time_ms,repeat:r.repeat,module_id:r.actor}]}).rows;return tr(v[0]?.label);}return null;}
function syncArchiveStatus(){
 const a=current?.history_retention;
 $('archiveStatus').textContent=a?.failed?tr('保留失败，实时观察不受影响'):a?.enabled?tr('本地保留 · ')+a.requested_days+tr(' 天'):tr('默认仅内存');
 $('archiveEnable').disabled=archiveBusy||!!a?.enabled;$('archiveDays').disabled=archiveBusy||!!a?.enabled;
 $('archiveDisable').disabled=archiveBusy||!(a?.enabled||a?.failed);$('archiveClear').disabled=archiveBusy||!a?.enabled;
}
function showArchive(){
 const list=$('archiveRows');list.replaceChildren();archiveExportRows=[];
 if(!archivePreview){list.append(elem('p',tr('未加载历史。'),'muted'));$('archiveExport').disabled=true;return;}
 const source=$('archiveSource').value,records=Array.isArray(archivePreview.records)?archivePreview.records:[];
 const matched=records.filter(r=>Object.hasOwn(archiveSources,r.source)&&!!archiveRecordLabel(r)&&Number.isSafeInteger(r.time_ms)&&(source==='all'||r.source===source));
 archiveExportRows=matched.slice(0,100);
 list.append(elem('p',tr('匹配 ')+matched.length+tr(' 条；预览和导出最近 ')+archiveExportRows.length+tr(' 条。仅历史，不表示当前运行状态。'),'muted'));
 for(const r of archiveExportRows){
  const details=archiveSources[r.source]+' · '+(receiptNames[r.actor]||tr('观察服务'))+(r.from&&r.to?' · '+(receiptNames[r.from]||tr('工具'))+' → '+(receiptNames[r.to]||tr('工具')):'')+(r.task_key?tr(' · 任务 ')+anon(r.task_key):'')+(r.session_key?tr(' · 会话 ')+anon(r.session_key):'')+(r.project_key?tr(' · 工作区 ')+anon(r.project_key):'')+(r.expected_abi!==null&&r.actual_abi!==null?tr(' · 需要 ABI ')+r.expected_abi+tr('，实际 ')+r.actual_abi:'');const row=elem('div',undefined,'diagnostic-row');row.append(elem('span',new Date(r.time_ms).toLocaleString(locale),'log-time'),elem('strong',archiveRecordLabel(r)+(r.repeat>1?' ×'+r.repeat:'')),elem('span',details,'muted'));list.append(row);
 }$('archiveExport').disabled=archiveExportRows.length===0;
}
async function refreshArchive(){
 try{const epoch=monitorScopeEpoch;const revision=monitorScopeRevision;const r=await apiFetch('/api/history',{headers:{'X-Graph-Token':token},cache:'no-store'});if(!r.ok)throw Error();const next=await r.json();if(epoch!==monitorScopeEpoch||revision!==monitorScopeRevision)return;archivePreview=next;showArchive();$('archiveMessage').textContent=archivePreview.retention==='local_opt_in'?tr('本地保留启用后的新历史；保留期按服务运行时清理，最多 3000 条。停止保留不会删除已有文件。'):tr('当前匿名内存记录；未读取或写入历史文件。');}
 catch{archivePreview=null;showArchive();$('archiveMessage').textContent=tr('历史暂不可用，实时观察仍可继续。');}
}
async function archiveAction(route){
 if(archiveBusy||monitorScopeBusy||monitorDisconnected)return;const epoch=monitorScopeEpoch;archiveBusy=true;syncArchiveStatus();
 try{const r=await apiFetch(route,{method:'POST',headers:{'X-Graph-Token':token,...(monitorScopeRevision!==null?{'X-Monitor-Scope-Revision':String(monitorScopeRevision)}:{})}});if(!r.ok)throw Error();if(epoch!==monitorScopeEpoch)return;if(route.endsWith('/clear')){$('archiveMessage').textContent=tr('已清空本地匿名历史，不会重新保存清空前的事件。');const next=await r.json();if(epoch!==monitorScopeEpoch)return;archivePreview=next;showArchive();}else{const state=await r.json();if(epoch!==monitorScopeEpoch)return;if(current)current.history_retention=state;await refreshArchive();}}
 catch{$('archiveMessage').textContent=tr('操作未成功；未确认修改历史，实时观察不受影响。');}
 finally{archiveBusy=false;syncArchiveStatus();}
}
$('archiveEnable').addEventListener('click',()=>{const days=$('archiveDays').value;if(['1','7','30'].includes(days)&&confirm(tr('允许本机从现在起保留新匿名任务、回执和诊断事件 ')+days+tr(' 天？不保存文本、路径或密钥。')))archiveAction('/api/history/enable/'+days);});
$('archiveDisable').addEventListener('click',()=>archiveAction('/api/history/disable'));
$('archiveClear').addEventListener('click',()=>{if(confirm(tr('清空本程序的全部本地匿名历史？不会删除 CLI 日志或会话。')))archiveAction('/api/history/clear');});
$('archiveRefresh').addEventListener('click',refreshArchive);
$('archiveSource').addEventListener('change',showArchive);
$('archiveExport').addEventListener('click',()=>{if(demoMode||!archiveExportRows.length)return;const data={retention:archivePreview?.retention,historical_only:true,records:archiveExportRows.map(({record_key,task_key,session_key,project_key,...r})=>({...r,task:task_key?.slice(0,8)??null,session:session_key?.slice(0,8)??null,project:project_key?.slice(0,8)??null}))},blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);const a=elem('a');a.href=url;a.download='CLI-Graph-anonymous-history.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});
let activePage='overview',savedOverviewScroll=0;
function activatePage(page,{focus=true,scroll=true}={}){
 const target=$('page-'+page);if(!target||!target.matches('[data-workbench-page]'))return;
 if(activePage!==page){
  if(activePage==='overview'&&graphFocus)setGraphFocus(false);
  if(activePage==='overview')savedOverviewScroll=$('graphScroll').scrollLeft;
  activePage=page;
  for(const panel of document.querySelectorAll('[data-workbench-page]'))panel.hidden=panel!==target;
  for(const button of document.querySelectorAll('[data-page]')){if(button.dataset.page===page)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
  if(scroll)window.scrollTo({top:0,behavior:'auto'});
 }
 if(focus)target.querySelector('h1')?.focus({preventScroll:true});
 if(page==='overview'&&current)requestAnimationFrame(()=>{renderGraph();renderDetail();$('graphScroll').scrollLeft=savedOverviewScroll;});
 if(page==='sessions'&&current){renderUsageDetails(current.usage_summary);renderResources();}
 if(page==='projects'&&current)renderProjects();
 if(page==='tasks'&&current)renderReceipts();
}
for(const button of document.querySelectorAll('[data-page],[data-jump]'))button.addEventListener('click',()=>activatePage(button.dataset.page||button.dataset.jump));
document.querySelector('.brand')?.addEventListener('click',e=>{e.preventDefault();activatePage('overview');});
let projectViewKey='';
function renderProjects(){
 if(!current||$('page-projects').hidden)return;
 const v=projectView(current,{disconnected:monitorDisconnected}),holder=$('projectCards');
 const key=JSON.stringify([v,current?.project_preferences?.aliases||[],demoMode]);if(key===projectViewKey)return;projectViewKey=key;
 textOf($('projectViewStatus'),demoMode?tr('模拟项目 · 非真实数据'):v.historical?tr('历史回放不推断项目归属'):v.stale?tr('当前记录可能已过时，仅显示最近可核实信息'):tr('按明确的当前会话工作区展示，不代表正在执行任务'));
 const expanded=new Set([...holder.querySelectorAll('.project-card-details[open]')].map(d=>d.closest('.project-card').dataset.key));holder.replaceChildren();
 if(!v.groups.length){holder.append(elem('p',tr('尚无可核实的项目或会话。基础监控仍可正常使用。'),'muted'));return;}
 for(const g of v.groups){
  const card=elem('article',undefined,'panel project-card'),heading=elem('h2',g.key?projectLabel(g.key):tr('未分组或多个工作区'));
  card.dataset.key=g.key||'ungrouped';const stats=elem('div',undefined,'project-stats');
  for(const [label,value] of [[tr('会话'),g.sessions],[tr('记录的任务'),g.recorded_tasks],[tr('记录待审批'),g.waiting],[tr('近期执行记录'),g.recent_running]]){const stat=elem('div');stat.append(elem('span',label,'muted'),elem('strong',number(value)));stats.append(stat);}
  const details=elem('details',undefined,'disclosure project-card-details');details.open=expanded.has(card.dataset.key);details.append(elem('summary',tr('详情')),elem('p',g.tools.map(h=>names[h]).filter(Boolean).join(' · ')||tr('未知工具'),'muted'),elem('p',tr('有观测记录的会话：')+number(g.observed_sessions)+' · '+tr('失败记录：')+number(g.failed)+' · '+tr('陈旧或冲突记录：')+number(g.stale),'muted'),elem('p',tr('最后活动：')+humanTime(g.last_activity_ms),'muted'));
  const usage=elem('p',tr('Token（当前工作区可见部分）：')+number(g.usage?.known_token_sum)+(g.usage?.stale?' · '+tr('上次'):''),'project-usage');
  const open=elem('button',tr('查看任务'),'text-button');open.type='button';open.disabled=!g.recorded_tasks;
  open.addEventListener('click',()=>{activatePage('tasks');if(frozenTasks)$('resumeTimeline').click();$('taskStateFilter').value='all';selectedTask=null;const filter=$('projectFilter');if([...filter.options].some(o=>o.value===(g.key||'unknown'))){filter.value=g.key||'unknown';}renderTasks();});
  card.append(heading,stats,usage,details,open);holder.append(card);
 }
}
function renderSidebarTools(){
 const holder=$('sidebarTools'),catalog=Array.isArray(current?.module_catalog)?current.module_catalog:null;
 holder.replaceChildren();
 const processNodes=[...nodesById.values()].filter(n=>n.status==='observed');
 const ids=catalog?catalog.filter(m=>Object.hasOwn(names,m.id)).map(m=>m.id):[...new Set(processNodes.map(n=>n.harness).filter(id=>Object.hasOwn(names,id)))];
 if(!ids.length){holder.append(elem('p',tr('暂无可显示工具'),'muted'));return;}
 for(const id of ids){
  const mod=catalog?.find(m=>m.id===id),count=processNodes.filter(n=>n.harness===id).length;
  const unavailable=mod&&mod.enabled!==true;
  const row=elem('div',undefined,'tool-summary'+(unavailable||count===0?' inactive':''));row.append(elem('i',undefined,id),elem('strong',names[id]),elem('small',unavailable?tr('未启用'):count?count+tr(' 进程'):tr('未检测')));
  holder.append(row);
 }
}
function renderRecentActivity(){
 const holder=$('recentActivity');holder.replaceChildren();
 const events=[];
 const task=current?.task_observation;if(Array.isArray(task?.timeline))for(const e of task.timeline.slice(-120)){
  if(!Object.hasOwn(names,e.harness)||!Object.hasOwn(taskEventNames,e.kind)||!Number.isSafeInteger(e.occurred_at_ms))continue;
  events.push({at:e.occurred_at_ms,label:names[e.harness]+' · '+taskEventNames[e.kind],source:tr('CLI 记录')});
 }
 const receipts=current?.task_receipts;if(Array.isArray(receipts?.events))for(const e of receipts.events.slice(-120)){
  if(!Object.hasOwn(receiptNames,e.actor)||!Object.hasOwn(receiptKinds,e.kind)||!Number.isSafeInteger(e.received_at_ms))continue;
  events.push({at:e.received_at_ms,label:receiptNames[e.actor]+' · '+receiptKinds[e.kind],source:tr('编排器回执')});
 }
 if(!events.length){holder.append(elem('p',tr('暂无可核实的任务活动。进程在线不代表正在执行任务。'),'muted'));return;}
 if(current.mode==='replay_capture'||current?.monitor_control?.paused===true)holder.append(elem('p',tr('回放或暂停期间保留的记录，不表示实时活动。'),'muted'));
 for(const e of events.sort((a,b)=>b.at-a.at).slice(0,6)){
  const row=elem('div',undefined,'activity-event');row.append(elem('time',humanTime(e.at),'log-time'),elem('strong',e.label),elem('span',e.source,'activity-source'));holder.append(row);
 }
}
// Consumer mode is explicit at launch. Professional mode and all pre-existing
// views/permissions are untouched. Missing tools are not fabricated graph nodes.
let consumerBusy=false,consumerKey='',consumerWelcomeShown=false,consumerLocalMessage='',consumerStarting=false,consumerGuidance=null,consumerGuidanceKey='';
const consumerErrors={PACKAGE_INTEGRITY_MISMATCH:tr('文件校验不符，已停止安装；不会覆盖已有文件。'),OFFICIAL_DOWNLOAD_FAILED:tr('官方安装包下载失败，请检查网络后重试。'),PACKAGE_TOO_LARGE:tr('安装包超出安全容量上限，请使用官网安装。'),ISOLATED_NPM_INSTALL_FAILED:tr('官方依赖解析失败，现有 CLI 不受影响，请检查网络或官方说明。'),ISOLATED_NPM_CI_FAILED:tr('依赖安装未完成，未修改全局环境。'),INSTALL_INVENTORY_CAPACITY:tr('安装体积或文件数超出当前安全上限，请使用官方安装方式。'),NPM_DEPENDENCY_GATES_REQUIRED:tr('本地 npm 不支持必要的安全安装限制，请使用官方说明。'),UNTRUSTED_NPM_LOCK_ENTRY:tr('依赖校验未通过，已停止安装。'),SETUP_WORKER_FAILED:tr('安装后台任务异常结束，未确认成功。'),INSTALLED_RUNTIME_MISMATCH:tr('本地安装记录与运行环境不匹配，请查看官方帮助。'),VERSION_CHECK_REQUIRES_OFFICIAL_MANUAL_ENTRYPOINT:tr('此版本需要官方手动启动方式，自动版本检查不可用。'),SETUP_UNAVAILABLE:tr('暂时无法连接官方安装服务，可打开官方帮助。'),OFFICIAL_METADATA_UNAVAILABLE:tr('暂时无法获取官方版本，请检查网络。'),OFFICIAL_METADATA_CHANGED:tr('官方版本内容发生变化，请重新检查。'),CLI_DEPENDENCY_PREFLIGHT_FAILED:tr('当前运行环境不兼容，请查看官方安装说明。'),INSUFFICIENT_OR_UNVERIFIED_DISK_SPACE:tr('磁盘空间不足或无法确认，请先留出至少 2 GB。'),NPM11_RUNTIME_REQUIRED:tr('当前运行环境不支持一键安装，请使用官方安装方式。'),PRE_RELEASE_REQUIRES_MANUAL_SELECTION:tr('目前没有稳定版可自动选择，请查看官方安装说明。'),CLI_ALREADY_FOUND:tr('已检测到该工具的启动器，无需重复安装。'),CLI_VERSION_ALREADY_INSTALLED:tr('此版本已存在，请使用已安装的工具。'),OPTIONAL_MODULE_NOT_AVAILABLE:tr('当前包中没有这个可信观测模块，可先查看工具帮助。'),SETUP_PLAN_EXPIRED_OR_INVALID:tr('安装确认已过期，请重新检查版本。'),OPEN_DIRECTORY_FAILED:tr('未能打开文件夹，请在工具页查看说明。')};
Object.assign(consumerErrors,{REMOTE_DLC_UNAVAILABLE:tr('当前发行版没有可下载的可信观测组件。请使用完整离线包。'),REMOTE_DLC_DOWNLOAD_UNAVAILABLE:tr('观测组件下载失败，请检查网络或使用离线包。'),DLC_DIGEST_MISMATCH:tr('观测组件校验失败，未安装任何内容。'),REMOTE_DLC_REDIRECT_REJECTED:tr('下载目标无法验证，已停止。'),DLC_LOCAL_BUNDLE_AVAILABLE:tr('本地已有可信组件，请直接启用。'),DLC_REMOVE_REQUIRES_PAUSED_DISABLED:tr('请暂停监控，并在重新选择工具时取消选中该组件。'),DLC_REMOVE_NOT_VERIFIED:tr('组件文件未通过校验，未执行移除。'),GUIDE_PAUSE_REQUIRED:tr('请先暂停监控，再重新选择工具。'),GUIDE_REOPEN_UNAVAILABLE:tr('请等待当前操作完成后再重新选择工具。'),UNSAFE_LOCAL_RUNTIME:tr('独立安装目录未通过安全检查。已有工具不受影响，请查看官方帮助。'),SETUP_BUSY_OR_NOT_STARTED:tr('请先开始观察，或等待当前安装/检查结束。'),SETUP_BUSY_OR_UNAVAILABLE:tr('当前操作暂不可用，其他工具仍可使用。'),LOCAL_INSTALL_NOT_FOUND:tr('独立安装记录不存在或无法验证；请重新检查工具状态。'),OPEN_DIRECTORY_UNSUPPORTED:tr('当前系统没有可用的文件夹打开方式，请使用官方帮助。')});
const consumerError=code=>consumerErrors[code]||tr('操作没有完成。现有工具和系统配置未被修改，请查看官方安装帮助。');
const recheckInstallErrors=new Set(['OFFICIAL_DOWNLOAD_FAILED','ISOLATED_NPM_INSTALL_FAILED','ISOLATED_NPM_CI_FAILED','SETUP_WORKER_FAILED','SETUP_UNAVAILABLE','OFFICIAL_METADATA_UNAVAILABLE','OFFICIAL_METADATA_CHANGED','CLI_DEPENDENCY_PREFLIGHT_FAILED','INSUFFICIENT_OR_UNVERIFIED_DISK_SPACE','SETUP_PLAN_EXPIRED_OR_INVALID']);
function compatibilityAdvice(a){
 const notes=[];const node=typeof a?.node_version==='string'&&/^v?\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(a.node_version)?a.node_version:null;
 const range=typeof a?.engine_range==='string'&&/^[0-9v. <>=~^|*xX-]{1,64}$/.test(a.engine_range)?a.engine_range:null;
 if(a?.engine_ok!==true)notes.push(a?.engine_ok===false?tr('Node 版本不符合该 CLI 要求')+(node?tr('（当前 ')+node+(range?tr('，需要 ')+range:'')+'）':'')+tr('。请查看官方兼容版本，不要修改整台电脑的 Node。'):tr('尚未确认 Node 兼容性。'));
 if(a?.os_ok!==true)notes.push(a?.os_ok===false?tr('此官方版本不支持当前操作系统。'):tr('尚未确认操作系统兼容性。'));
 if(a?.arch_ok!==true)notes.push(a?.arch_ok===false?tr('此官方版本不支持当前处理器架构。'):tr('尚未确认处理器架构。'));
 if(a?.disk_ok!==true)notes.push(tr('磁盘空间不足或无法确认，请先留出至少 2 GB。'));
 return tr('暂不能自动安装。')+(notes.join('')||tr('未通过安装前检查。'))+tr('没有开始下载或修改现有工具。');
}
function renderInstallGuidance(c,job,busy){
 let row=$('consumerHelpActions');if(!row){row=elem('div',undefined,'consumer-help-actions');row.id='consumerHelpActions';row.hidden=true;row.setAttribute('role','group');row.setAttribute('aria-label',tr('安装问题的下一步'));$('consumerSetupStatus').after(row);}
 let g=c.started?consumerGuidance:null;
 if(!g&&c.started&&job&&!job.running&&job.error&&Object.hasOwn(names,job.id))g={id:job.id,recheck:recheckInstallErrors.has(job.error)&&!job.observation_note,action:'install'};
 if(!g||!Object.hasOwn(names,g.id)){consumerGuidanceKey='';row.hidden=true;row.replaceChildren();return;}
 const key=JSON.stringify([g,busy]);if(key===consumerGuidanceKey)return;consumerGuidanceKey=key;row.hidden=false;row.replaceChildren();
 if(g.recheck){const b=elem('button',g.action==='verify'?tr('重新检查版本'):tr('重新检查'),'consumer-recheck');b.type='button';b.disabled=busy;b.addEventListener('click',()=>consumerAction(g.action||'install',g.id,g.version));row.append(b);}
 const url=officialCliLinks[g.id];if(url){const a=elem('a',tr('官方安装帮助'),'consumer-help');a.href=url;a.target='_blank';a.rel='noopener noreferrer';row.append(a);}
 if(!row.children.length)row.hidden=true;
}
const consumerState={preparing:tr('准备安装'),checking:tr('核对官方安装包与运行环境'),downloading:tr('下载官方安装包'),installing:tr('正在独立安装（可能需要几分钟）'),verifying:tr('检查本地 CLI 版本'),installed_not_executed:tr('安装完成 · 尚未启动 CLI'),version_verified_no_model:tr('版本检查通过 · 未调用模型'),version_not_verified_manual_setup_required:tr('安装文件存在，但版本检查未通过，请查看官方说明'),failed:tr('安装或检查失败')};
async function consumerPost(route){
 const response=await apiFetch('/api/consumer/'+route,{method:'POST',headers:{'X-Graph-Token':token}}),doc=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(doc.error||'SETUP_UNAVAILABLE');return doc;
}
async function consumerAction(action,id,version){
 if(consumerBusy)return;consumerBusy=true;consumerLocalMessage='';consumerGuidance=null;consumerKey='';renderConsumer();
 try{
  if(action==='install'){
   consumerLocalMessage=tr('正在获取官方推荐版本…');renderConsumer();
   const plan=await consumerPost('prepare/'+id);
   if(!plan.compatible||!plan.key){consumerLocalMessage=compatibilityAdvice(plan.assessment);consumerGuidance={id,action:'install',recheck:true};return;}
   if(!confirm(tr('安装 ')+plan.package+' '+plan.version+(plan.release_channel==='prerelease'?tr('（官方预发行版）'):'')+tr('？\n\n只从官方 npm 下载并安装到 CLI Graph 的独立目录，不修改系统 Node、PATH 或已有 CLI；如有可信本地观测模块，同时启用进程观察。不自动登录、启动或调用模型。'))){consumerLocalMessage=tr('已取消安装。没有进行下载。');return;}
   await consumerPost('install/'+plan.key);consumerLocalMessage=tr('安装已开始，请等待完成。');
  }else if(action==='download-dlc'){
   const plan=current.consumer?.entries?.find(x=>x.id===id)?.remote_dlc;
   if(!plan?.available||!confirm(tr('从 CLI Graph 的官方发行页下载 ')+(names[id]||id)+tr(' 观测组件 ')+plan.version+tr('？\n\n仅下载并校验 ')+plan.size+tr(' 字节的规则文件，不安装 CLI、不启用监控、不登录或调用模型。')))return;
   consumerLocalMessage=tr('正在下载并校验观测组件…');renderConsumer();await consumerPost('download-dlc/'+id);consumerLocalMessage=tr('观测组件已安装，当前未启用。选择「启用观察」后才开始观察。');
  }else if(action==='remove-dlc'){
   if(!confirm(tr('移除 ')+(names[id]||id)+tr(' 的本地观测组件？不会卸载 CLI、删除会话或改变其他工具。')))return;
   await consumerPost('remove-dlc/'+id);consumerLocalMessage=tr('已移除观测组件。');
  }else if(action==='enable'){
   if(!confirm(tr('启用 ')+(names[id]||id)+tr(' 本地进程观察？只安装/启用已校验的轻量观测模块，不读取私有会话。')))return;
   await consumerPost('enable/'+id);consumerLocalMessage=tr('已启用该工具的进程观察。');
  }else if(action==='verify'){
   if(!confirm(tr('在独立临时环境中运行该 CLI 的 --version 检查？不会调用模型。')))return;
   await consumerPost('verify/'+id+'/'+encodeURIComponent(version));consumerLocalMessage=tr('版本检查已开始。');
  }else if(action==='open'){
   await consumerPost('open/'+id+'/'+encodeURIComponent(version));consumerLocalMessage=tr('已请求打开安装文件夹。Windows 双击 Start-CLI.cmd 即可手动启动；不会自动发送任务。');
  }
 }catch(e){consumerLocalMessage=consumerError(e.message);consumerGuidance={id,action,version,recheck:(action==='install'&&recheckInstallErrors.has(e.message))||(action==='verify'&&typeof version==='string')};}
 finally{consumerBusy=false;consumerKey='';renderConsumer();}
}
function renderConsumer(){
 const c=current?.consumer,box=$('consumerTools'),welcome=$('consumerWelcome');
 if(!c?.enabled){box.hidden=true;document.body.classList.remove('consumer-welcome-open');if(welcome.open)welcome.close();return;}
 box.hidden=false;$('consumerSkip').hidden=!c.guide_supported;document.body.classList.toggle('consumer-welcome-open',!c.started||consumerStarting);
 if(!c.started&&!consumerWelcomeShown){consumerWelcomeShown=true;welcome.showModal();}
 if(c.started&&welcome.open&&!consumerStarting)welcome.close();
 const job=c.job,jobBusy=!!job&&job.running===true,busy=consumerBusy||c.preparing||jobBusy;const absent=(c.entries||[]).filter(e=>e.launcher_status!=='launcher_found_version_unverified'&&!e.installed?.length).length;$('consumerToolsToggle').textContent=tr('＋ 接入工具')+(absent?' · '+absent:'');
 if(job&&!job.running&&consumerLocalMessage.includes(tr('已开始')))consumerLocalMessage='';
 const reopen=$('consumerReopenGuide');reopen.hidden=!c.guide_reopen_supported||!c.started||$('consumerToolCards').hidden;reopen.disabled=busy;
 const status=consumerLocalMessage||(!c.started?tr('开始使用后可选择工具。'):c.preference_state==='unavailable'?tr('无法安全读取或保存本地选择，本次仍可使用。'):c.preference_state==='remembered'&&current.monitor_control?.paused?tr('已恢复上次工具选择。点击继续监控后才开始观察。'):'');
 $('consumerSetupStatus').textContent=status+(job?' '+(names[job.id]||job.id)+' '+job.version+' · '+(consumerState[job.state]||tr('状态未知'))+(job.error?'。'+consumerError(job.error):'')+(job.observation_note?tr('。CLI 安装记录已保存；观测模块需另行启用。'):''):'');
 renderInstallGuidance(c,job,busy);
 const key=JSON.stringify([c.entries,current.module_catalog,current.monitor_mode?.choices,current.monitor_control?.paused,current.monitor_control?.running,busy,c.started,c.installation_mode,job?.id,job?.state]);
 if(key===consumerKey)return;consumerKey=key;
 const holder=$('consumerToolCards'),expanded=new Set([...holder.querySelectorAll('.consumer-tool-detail[open]')].map(n=>n.dataset.cli));holder.replaceChildren();
 for(const item of c.entries||[]){
  const id=item.id;if(!Object.hasOwn(names,id))continue;
  const enabled=current.monitor_mode?.choices?.find(m=>m.id===id)?.process_enabled??current.module_catalog?.find(m=>m.id===id)?.enabled??(id==='codex'),found=item.launcher_status==='launcher_found_version_unverified',installed=item.installed?.[0];
  const card=elem('div',undefined,'consumer-tool-card'+(found||installed?' available':' missing'));
  const main=elem('div',undefined,'consumer-tool-main'),title=elem('div',undefined,'consumer-tool-title');title.append(elem('i',undefined,'tool-indicator '+id),elem('strong',names[id]));main.append(title);
  const short=elem('span',found?tr('已检测 · 未核实版本'):installed?tr('本地安装'):tr('未检测'),'consumer-tool-state');main.append(short);if((found||installed)&&!enabled&&item.module==='not_available_or_unsafe')short.textContent+=tr(' · 观察不可用');card.append(main);
  const actions=elem('div',undefined,'consumer-tool-actions');
  const detail=elem('details',undefined,'consumer-tool-detail disclosure');detail.dataset.cli=id;detail.open=expanded.has(id);detail.append(elem('summary',tr('详情 · 账号设置')));
  const info=elem('div',undefined,'consumer-tool-info');info.append(elem('small',found?tr('检测到启动器 · 版本未核实'):installed?tr('本地安装 ')+installed.version:tr('未检测到可用启动器，不代表未安装。刚安装的工具可能需要重新打开 CLI Graph 才能找到；也可查看官方帮助。'),'muted'),elem('small',enabled?tr('观测组件：已选中'):tr('观测组件：未启用'),'muted'),elem('small',enabled&&current.monitor_control?.running&&!current.monitor_control?.paused?tr('监控：正在运行'):current.monitor_control?.paused?tr('监控：已暂停'):tr('监控：未运行'),'muted'));
  function add(label,action,version=null,primary=false){const b=elem('button',label,primary?'consumer-install-button':undefined);b.type='button';b.disabled=busy||!c.started;b.addEventListener('click',()=>consumerAction(action,id,version));actions.append(b);}
  if(!found&&!installed){
   if(c.installation_mode==='official_help_only'){const a=elem('a',tr('官方安装'),'button-link consumer-install-button');a.href=officialCliLinks[id];a.target='_blank';a.rel='noopener noreferrer';actions.append(a);info.append(elem('small',tr('此便携版未内置 npm；请通过官方说明安装，随后返回重新检测。'),'muted'));}
   else add(tr('安装 CLI'),'install',null,true);
  }
  if(installed){add(tr('检查版本'),'verify',installed.version);add(tr('打开文件夹'),'open',installed.version);if(!installed.launcher)info.append(elem('small',tr('此安装没有自动启动入口，可查看官方帮助'),'muted'));}
  if(!enabled&&['builtin','bundled_available','installed_disabled'].includes(item.module))add(tr('启用观察'),'enable');
  if(!enabled&&item.module!=='bundled_available'&&item.remote_dlc?.available)add(tr('下载观测组件'),'download-dlc');
  if(!enabled&&current.monitor_control?.paused&&item.module==='installed_disabled'&&id!=='codex')add(tr('移除组件'),'remove-dlc');
  if(!enabled&&item.module==='not_available_or_unsafe'&&!item.remote_dlc?.available)info.append(elem('small',tr('此版本未包含独立观测模块'),'muted'));
  const url=officialCliLinks[id];if(url){const a=elem('a',tr('官方帮助'),'consumer-help');a.href=url;a.target='_blank';a.rel='noopener noreferrer';info.append(a);}
  const auth=authHelp(id);if(auth)info.append(auth);detail.append(info);if(actions.children.length)card.append(actions);card.append(detail);holder.append(card);
 }
}
$('consumerWelcome').addEventListener('cancel',e=>e.preventDefault());
function guideChoices(){return [...$('consumerGuideChoices').querySelectorAll('input:checked')].map(input=>input.value);}
function syncGuideButton(){const ids=guideChoices(),n=ids.length;const b=$('consumerGuideStart');b.replaceChildren(document.createTextNode(n?tr('开始观察 ')+n+tr(' 个工具'):tr('进入工作台')),elem('span','→'));
 const details=$('consumerGuideAuth'),holder=$('consumerGuideAuthList');details.hidden=n===0;holder.replaceChildren();for(const id of ids){const help=authHelp(id);if(help){const title=elem('strong',names[id]);holder.append(title,help);}}
}
function openGuide(){
 const c=current?.consumer,holder=$('consumerGuideChoices');if(!c?.guide_supported)return false;
 holder.replaceChildren();for(const item of c.entries||[]){if(!Object.hasOwn(names,item.id))continue;
  const label=elem('label',undefined,'guide-choice'),input=document.createElement('input');input.type='checkbox';input.value=item.id;input.checked=!!c.guide?.selected?.includes(item.id);input.addEventListener('change',syncGuideButton);
  const copy=elem('span'),detected=item.launcher_status==='launcher_found_version_unverified'||item.installed?.length;
  const observation=['builtin','bundled_available','installed_disabled'].includes(item.module)?tr('可接入'):item.remote_dlc?.available?tr('可稍后下载观测组件'):tr('观测组件尚不可用');
  copy.append(elem('strong',names[item.id]),elem('small',(detected?tr('已检测到启动入口'):tr('未检测到 CLI'))+' · '+observation));label.append(input,copy);holder.append(label);
 }
 const welcome=$('consumerWelcome');welcome.classList.add('guiding');welcome.setAttribute('aria-labelledby','consumerGuideTitle');$('consumerGuide').hidden=false;$('consumerWelcomeStatus').textContent='';syncGuideButton();holder.querySelector('input')?.focus({preventScroll:true});return true;
}
function closeGuide(){const welcome=$('consumerWelcome');welcome.classList.remove('guiding');welcome.setAttribute('aria-labelledby','consumerWelcomeTitle');$('consumerGuide').hidden=true;$('consumerWelcomeStatus').textContent='';$('consumerStart').focus({preventScroll:true});}
async function enterWorkbench(route){
 const welcome=$('consumerWelcome'),animation=$('consumerLaunchAnimation');if(consumerStarting)return;
 consumerStarting=true;const buttons=['consumerStart','consumerSkip','consumerGuideStart','consumerGuideBack','consumerGuideSkip'].map($);buttons.forEach(b=>b.disabled=true);$('consumerWelcomeStatus').textContent=tr('正在准备工作台…');
 try{
  const setup=await consumerPost(route);if(current)current.consumer=setup;
  if(setup.guide?.unavailable?.length){consumerLocalMessage=tr('部分观测组件暂不可用：')+setup.guide.unavailable.map(id=>names[id]||id).join('、')+tr('。可稍后从接入工具中设置。');}
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&welcome.open){
   animation.hidden=false;welcome.classList.add('launching');await new Promise(resolve=>setTimeout(resolve,1400));
  }
  consumerStarting=false;animation.hidden=true;welcome.classList.remove('launching','guiding');welcome.setAttribute('aria-labelledby','consumerWelcomeTitle');$('consumerGuide').hidden=true;if(welcome.open)welcome.close();consumerKey='';renderConsumer();$('workbenchMain').focus({preventScroll:true});
 }catch(e){consumerStarting=false;animation.hidden=true;welcome.classList.remove('launching');$('consumerWelcomeStatus').textContent=consumerError(e.message);renderConsumer();}
 finally{buttons.forEach(b=>b.disabled=false);}
}
$('consumerStart').addEventListener('click',()=>{if(!openGuide())void enterWorkbench('start');});
$('consumerSkip').addEventListener('click',()=>enterWorkbench('guide/none'));
$('consumerGuideBack').addEventListener('click',closeGuide);
$('consumerGuideSkip').addEventListener('click',()=>enterWorkbench('guide/none'));
$('consumerGuideStart').addEventListener('click',()=>{const ids=guideChoices();void enterWorkbench('guide/'+(ids.length?ids.join(','):'none'));});
$('consumerReopenGuide').addEventListener('click',async()=>{if(consumerBusy)return;if(!current?.monitor_control?.paused){consumerLocalMessage=tr('请先暂停监控，再重新选择工具。');renderConsumer();return;}consumerBusy=true;consumerLocalMessage='';try{const state=await consumerPost('guide/reopen');current.consumer=state;consumerWelcomeShown=false;consumerKey='';renderConsumer();openGuide();}catch(e){consumerLocalMessage=consumerError(e.message);}finally{consumerBusy=false;renderConsumer();}});
$('consumerToolsToggle').addEventListener('click',()=>{const cards=$('consumerToolCards'),b=$('consumerToolsToggle');cards.hidden=!cards.hidden;b.setAttribute('aria-expanded',String(!cards.hidden));renderConsumer();});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||$('consumerWelcome').open||$('page-overview').hidden)return;
 const cards=$('consumerToolCards');
 if(!$('consumerTools').hidden&&!cards.hidden){$('consumerToolsToggle').click();$('consumerToolsToggle').focus();e.preventDefault();return;}
 for(const id of ['graphViewDetails','metricDetails','graphLegendDetails','inspectorDetails']){const d=$(id);if(d.open){d.open=false;if(id==='inspectorDetails')$('graphScroll').focus({preventScroll:true});else d.querySelector('summary').focus();e.preventDefault();return;}}
 if(graphFocus){setGraphFocus(false);e.preventDefault();}
});
$('inspectorDetails').addEventListener('toggle',()=>{if(!$('inspectorDetails').open&&selected){selected=null;renderGraph();renderDetail();$('graphScroll').focus({preventScroll:true});}});
let monitorDisconnected=false,monitorScopeBusy=false,monitorScopeKey='',monitorScopeEpoch=0,monitorScopeRevision=null;
const scopeStateLabels={disabled:tr('组件未启用'),available:tr('会话组件已验证'),not_packaged:tr('当前包不含会话组件'),not_installed:tr('会话组件未安装'),incompatible_platform:tr('当前平台不支持该组件'),corrupt_or_unsafe:tr('组件校验失败，未执行')};
const scopeErrors={REMOTE_SESSION_UNAVAILABLE:tr('当前发行版没有可下载的已验证会话组件。可使用完整离线包。'),SESSION_REMOVE_REQUIRES_PAUSED_DISABLED:tr('先切换为基础监控并暂停，再移除会话组件。'),MONITOR_NOT_READY:tr('请先开始使用，等待其他安装操作结束。'),SESSION_SELECTION_UNAVAILABLE:tr('所选组件尚未启用或校验未通过，请检查列表。'),SESSION_CONSENT_REQUIRED:tr('请先选择工具并同意本地会话读取。'),SESSION_COMPANION_UNAVAILABLE:tr('没有可验证的本地会话包。请检查发行包是否完整。'),SESSION_COMPANION_VERIFICATION_FAILED:tr('本地会话组件校验或安装失败；没有启动组件。'),MONITOR_SCOPE_STOP_FAILED:tr('未能确认旧采集器已停止。请重新启动本程序；未启用新范围。'),MONITOR_SCOPE_UNAVAILABLE:tr('范围切换未完成，请重新检查组件。'),MONITOR_SCOPE_START_FAILED:tr('新采集器启动失败，已回到暂停的基础监控。可恢复监控重试。')};
const scopeError=code=>scopeErrors[code]||consumerErrors[code]||tr('操作未完成，请检查连接或诊断日志。');
function clearScopeMemory(){
 frozenTasks=null;selectedTask=null;selectedReceipt=null;receiptReplay=null;selected=null;collapsedRoots.clear();
 archivePreview=null;archiveExportRows=[];showArchive();closeNotice();notificationGate?.setEnabled(false);$('notifyToggle').textContent=tr('本机通知：关闭');$('notifyQuiet').disabled=true;$('notifyStatus').textContent=tr('监控范围已切换，请按需重新开启通知。');
 $('projectFilter').value='all';$('taskStateFilter').value='all';
 for(const id of ['diagProject','diagTask','notifyProject','notifyTask'])$(id).value='all';
 $('archiveMessage').textContent=tr('范围已切换。匿名历史未自动保留，已保存文件没有删除。');
}
function selectedScopeIds(){return [...document.querySelectorAll('#monitorModeChoices input:checked:not(:disabled)')].map(x=>x.value);}
function updateScopeButtons(){
 const m=current?.monitor_mode,blocked=monitorDisconnected||monitorScopeBusy||m?.downloading||monitorBusy||archiveBusy||consumerBusy||current?.consumer?.preparing||current?.consumer?.job?.running||current?.consumer?.started!==true;
 $('monitorModeBasic').disabled=monitorDisconnected||monitorScopeBusy||monitorBusy||current?.consumer?.started!==true||m?.mode!=='detailed';
 $('monitorModeDetailed').disabled=blocked||!$('monitorModeConsent').checked||selectedScopeIds().length===0;
 $('monitorModeClose').disabled=monitorScopeBusy;
 for(const b of document.querySelectorAll('#monitorModeChoices button'))b.disabled=blocked;
 for(const b of document.querySelectorAll('.monitor-mode-open'))b.disabled=monitorDisconnected||monitorScopeBusy||monitorBusy||current?.consumer?.started!==true;
}
function renderMonitorMode(){
 const m=current?.monitor_mode,visible=!!m&&current?.consumer?.started===true&&!consumerStarting;
 for(const b of document.querySelectorAll('.monitor-mode-open')){b.hidden=!visible;b.textContent=m?.mode==='detailed'?tr('任务 / Token'):tr('基础监控');b.title=tr('查看或切换本机监控范围');}
 if(!visible){if($('monitorModeDialog').open&&!monitorScopeBusy)$('monitorModeDialog').close();return;}
 const health=current?.session_feed?.health;
 $('monitorModeCurrent').textContent=m.mode==='detailed'?tr('当前：')+(m.session_modules||[]).map(id=>names[id]).join('、')+' · '+(current?.monitor_control?.paused?tr('已暂停'):label(health||'unknown'))+(health==='no_sources'?tr('。还没有可核实的本地记录。'):''):tr('当前：基础进程监控（未读取会话）。');
 const holder=$('monitorModeChoices'),key=JSON.stringify([m.choices,m.session_modules,current.monitor_control?.paused]),hadChoices=holder.children.length>0,selectedIds=new Set([...holder.querySelectorAll('input:checked')].map(x=>x.value));
 if(key!==monitorScopeKey){
  monitorScopeKey=key;holder.replaceChildren();
  for(const c of m.choices||[]){
   if(!Object.hasOwn(names,c.id))continue;
   const row=elem('div',undefined,'monitor-mode-choice'),lab=elem('label'),input=elem('input');input.type='checkbox';input.value=c.id;input.disabled=c.state!=='available'||c.process_enabled!==true;
   input.checked=!input.disabled&&(hadChoices?selectedIds.has(c.id):(m.session_modules||[]).includes(c.id));input.addEventListener('change',updateScopeButtons);
   const text=elem('span');text.append(elem('strong',names[c.id]),elem('small',(scopeStateLabels[c.state]||tr('状态未知'))+(c.process_enabled?'':tr(' · 进程观察未启用'))+(['kimi-code','minimax-code'].includes(c.id)?tr(' · 会话及部分用量'):tr(' · 任务与用量记录'))));lab.append(input,text);row.append(lab);
   if(c.state==='not_installed'&&c.bundled){const b=elem('button',tr('安装本地会话组件'));b.type='button';b.addEventListener('click',()=>scopeCompanion(c.id));row.append(b);}
   else if(c.state==='not_installed'&&c.remote_dlc?.available){const b=elem('button',tr('下载会话组件'));b.type='button';b.addEventListener('click',()=>scopeCompanion(c.id,'download'));row.append(b);}
   else if(c.state==='available'&&!c.process_enabled){const b=elem('button',tr('启用进程观察'));b.type='button';b.addEventListener('click',()=>scopeProcess(c.id));row.append(b);}
   if(c.id!=='codex'&&c.state==='available'&&current.monitor_control?.paused&&!(m.session_modules||[]).includes(c.id)){const b=elem('button',tr('移除会话组件'));b.type='button';b.addEventListener('click',()=>scopeCompanion(c.id,'remove'));row.append(b);}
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
 const res=await apiFetch('/api/monitor/'+route,{method:'POST',headers:{'X-Graph-Token':token,...(payload?{'Content-Type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{})}),doc=await res.json().catch(()=>({}));
 return {res,doc};
}
async function switchScope(mode){
 if(monitorDisconnected||monitorScopeBusy)return;
 const ids=selectedScopeIds();if(mode==='detailed'&&(!ids.length||!$('monitorModeConsent').checked))return;
 monitorScopeBusy=true;monitorScopeEpoch++;updateScopeButtons();updateMonitorButton();$('monitorModeStatus').textContent=tr('正在核实并切换本机采集器…');
 try{
  const {res,doc}=await scopeRequest('mode',mode==='basic'?{mode}:{mode,session_modules:ids,consent:'local_session_metadata_v1'});
  if(doc.changed){
   monitorScopeRevision=doc.revision;clearScopeMemory();
   current={...current,monitor_mode:doc,monitor_control:doc.monitor_control,history_retention:doc.history_retention,session_feed:{health:doc.mode==='basic'?'disabled':'unavailable',nodes:[]},task_observation:null,usage_summary:null,diagnostic_log:{entries:[]},task_receipts:{state:'disabled'}};
   monitorScopeKey='';$('monitorModeChoices').replaceChildren();$('monitorModeConsent').checked=false;render();
  }
  if(!res.ok)throw Error(doc.error);
  $('monitorModeStatus').textContent=doc.mode==='basic'?tr('已停止会话采集。'):tr('已选择所需工具。记录可能需要等待采集。');
  if(!$('monitorModeDialog').open)return;
  if(!doc.failed)$('monitorModeDialog').close();
 }catch(e){$('monitorModeStatus').textContent=scopeError(e.message);}
 finally{monitorScopeBusy=false;monitorScopeEpoch++;renderMonitorMode();updateMonitorButton();}
}
async function scopeCompanion(id,action='install'){
 const msg=action==='download'?tr('从 CLI Graph 官方发行页下载并验证 ')+names[id]+tr(' 会话组件？安装后保持未启用，不读取会话；之后须单独同意。'):action==='remove'?tr('移除 ')+names[id]+tr(' 的会话观察组件？不会删除原 CLI 或它的会话。'):tr('验证并安装发行包中的 ')+names[id]+tr(' 会话观察组件？仅安装本地组件，不执行或读取会话；之后须另行选择监控范围。');
 if(monitorScopeBusy||!confirm(msg))return;
 monitorScopeBusy=true;monitorScopeEpoch++;updateScopeButtons();
 try{const {res,doc}=await scopeRequest('session-'+action+'/'+id);if(!res.ok)throw Error(doc.error);$('monitorModeStatus').textContent=action==='remove'?tr('会话组件已移除。'):tr('组件已安装并验证。选择工具并同意后才会开始读取。');}
 catch(e){$('monitorModeStatus').textContent=scopeError(e.message);}
 finally{monitorScopeBusy=false;monitorScopeEpoch++;monitorScopeKey='';updateScopeButtons();}
}
async function scopeProcess(id){
 if(monitorScopeBusy)return;monitorScopeBusy=true;monitorScopeEpoch++;updateScopeButtons();
 try{await consumerPost('enable/'+id);$('monitorModeStatus').textContent=tr('进程观察已启用；会话读取仍需单独确认。');}
 catch(e){$('monitorModeStatus').textContent=scopeError(e.message);}
 finally{monitorScopeBusy=false;monitorScopeEpoch++;monitorScopeKey='';updateScopeButtons();}
}
$('monitorModeBasic').addEventListener('click',()=>switchScope('basic'));
$('monitorModeDetailed').addEventListener('click',()=>switchScope('detailed'));
const releaseTagText=v=>typeof v==='string'&&/^v(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})(?:-preview)?$/.test(v)?v:null;
let releaseBusy=false;
function renderReleaseInfo(){
 $('releaseCurrent').textContent=tr('当前版本：')+(releaseTagText(current?.build_release_tag)||tr('源码构建或未知版本'));
 $('releaseCheck').disabled=releaseBusy||monitorDisconnected||!current;
}
$('releaseCheck').addEventListener('click',async()=>{
 if(demoMode||releaseBusy||!current||monitorDisconnected)return;
 releaseBusy=true;renderReleaseInfo();$('releaseStatus').textContent=tr('正在查询公开发行信息…');
 try{
  const r=await apiFetch('/api/release/check',{method:'POST',headers:{'X-Graph-Token':token},cache:'no-store'});if(!r.ok)throw Error();const d=await r.json(),latest=releaseTagText(d.latest);
  $('releaseStatus').textContent=d.state==='available'&&latest?tr('发现 ')+latest+(latest.endsWith('-preview')?tr('（预发行版）'):tr('（稳定版）'))+tr('，有本平台安装包。请到官方发行页核对运行环境与 SHA256 后自行下载。'):d.state==='none_found'?tr('最近 30 个公开发行记录中未发现较新的本平台版本。'):d.state==='unknown_build'?tr('当前是未标记的源码构建，不能判断是否需要更新。请查看官方发行页。'):d.state==='unsupported_platform'?tr('此系统架构暂无自动版本比较，请查看官方发行页。'):tr('连接失败或发行信息暂不可用，未进行任何更新。');
 }catch{$('releaseStatus').textContent=tr('暂时无法检查更新；请稍后重试。');}finally{releaseBusy=false;renderReleaseInfo();}
});
function render(){
 renderReleaseInfo();syncArchiveStatus();
 const replay=current.mode==='replay_capture';
 if(replay&&!replayInitialized){$('history').checked=true;replayInitialized=true;}
 syncModuleFilters();flatten();
 badge($('mode'),demoMode?tr('演示 · 模拟'):replay?tr('录制回放 · ')+(current.evidence_class==='synthetic'?tr('合成'):tr('实机')):current.mode==='live_macos'||current.cli_help?.platform==='darwin'?tr('macOS 实时'):current.mode==='live_linux'||current.cli_help?.platform==='linux'?tr('Linux 实时'):current.mode==='live_windows'||current.cli_help?.platform==='win32'?tr('Windows 实时'):tr('未知'),demoMode||replay?'replay':'ready');
 const processState=current.process_streams?.[0]?.health||'unavailable',metrics=displayed();
 $('processCount').textContent=metrics.runtimeCount;
 $('processBreakdown').textContent=metrics.rawCount+tr(' 原始进程 / ')+metrics.services+tr(' 后台 / ')+metrics.folded.size+tr(' 已折叠')+(metrics.unresolvedLaunchers?' / '+metrics.unresolvedLaunchers+tr(' 未折叠启动器'):'');
 $('edgeCount').textContent=[...edgesById.values()].filter(e=>e.kind==='process_ancestry'&&e.confidence==='confirmed'&&(replay||e.status==='observed')).length;
 $('sessionCount').textContent=(current.session_feed?.nodes||[]).filter(n=>n.status==='observed').length;
 $('healthLabel').textContent=label(processState);
 $('healthNote').textContent=processState==='degraded'?tr('有些信息暂时读不到，已显示的信息仍有效'):current.identity_quality==='isolated_service_run'?tr('本次启动内的信息可靠'):tr('系统进程与会话信息分开核实');
 badge($('connection'),demoMode?tr('未连接真实数据'):current?.monitor_control?.paused?tr('监控已暂停'):replay?tr('固定快照'):label(processState),demoMode||current?.monitor_control?.paused?'neutral':replay?'replay':processState);
 $('lastSeen').textContent=tr('刷新 ')+humanTime(current.timestamp_ms);
 $('graphViewMode').textContent=replay?tr('· 历史回放'):current?.monitor_control?.paused?tr('· 已暂停'):'';
 $('notice').classList.toggle('attention',!!current?.monitor_control?.paused||replay||processState!=='ready');
 $('notice').textContent=current?.monitor_control?.paused?tr('已暂停采集，实际 CLI 继续运行。'):replay?tr('历史回放，不是正在运行的 CLI。'):processState!=='ready'?tr('采集状态：')+label(processState)+'。'+(processState==='degraded'?tr('部分信息暂不可用。'):''):tr('连线仅表示已确认的启动关系，不代表任务传输。');
 if(demoMode){$('notice').textContent=tr('以下均为模拟示例，启动关系和任务传递由不同证据展示。');$('healthLabel').textContent=tr('模拟');$('healthNote').textContent=tr('未读取本机进程或会话。');$('lastSeen').textContent=tr('模拟场景');$('graphViewMode').textContent=tr('· 模拟示例');}
 if(metrics.hidden)$('notice').textContent+=tr(' 有 ')+metrics.hidden+tr(' 个节点因显示上限未展示。');if(metrics.collapsedCount)$('notice').textContent+=' · '+tr('已折叠后代：')+metrics.collapsedCount;if(metrics.matchingNodes.length>100&&!$('groupProcesses').checked)$('notice').textContent+=' · '+tr('节点较多，可在筛选中启用按工具概览');
 renderGraph(metrics);renderProjects();renderReceiptFlow();renderDetail();renderSources();renderSessions();renderResources();renderTelemetry();renderTasks();renderReceipts();renderCliHelp();renderSidebarTools();renderRecentActivity();renderConsumer();renderMonitorMode();syncNotificationOptions();updateMonitorButton();observeNotifications();
}
for(const c of document.querySelectorAll('.toolbar input'))c.addEventListener('change',()=>{if(current)render();});
let lastWidth=0;
new ResizeObserver(entries=>{const width=Math.round(entries[0].contentRect.width);if(width>0&&width!==lastWidth){lastWidth=width;if(current)renderGraph();}}).observe($('graphScroll'));
async function refresh(){
 if(demoMode)return;
 if(!/^[a-f0-9]{64}$/.test(token)){badge($('connection'),tr('缺少访问授权'),'unavailable');$('notice').classList.add('attention');$('notice').textContent=tr('请使用启动终端打印的本机浏览器链接。');return;}
 try{const epoch=monitorScopeEpoch;const res=await apiFetch('/api/graph',{headers:{'X-Graph-Token':token},cache:'no-store'});if(!res.ok)throw new Error(res.status===401?'unauthorized':'unavailable');const next=await res.json();if(epoch===monitorScopeEpoch&&!monitorScopeBusy){const revision=next?.monitor_mode?.revision??null;if(monitorScopeRevision!==null&&revision!==monitorScopeRevision){clearScopeMemory();resetScopeOptions();if($('monitorModeDialog').open)$('monitorModeDialog').close();}monitorDisconnected=false;monitorScopeRevision=revision;current=next;render();}}
 catch{
  monitorDisconnected=true;
  if(current){
   const stale=n=>n.status==='observed'?{...n,status:'stale'}:n;
   current={...current,process_streams:(current.process_streams||[]).map(x=>({...x,health:'unavailable',nodes:(x.nodes||[]).map(stale),edges:(x.edges||[]).map(stale)})),session_feed:current.session_feed?{...current.session_feed,health:current.session_feed.health==='disabled'?'disabled':'unavailable',nodes:(current.session_feed.nodes||[]).map(stale)}:null,usage_summary:current.usage_summary?{...current.usage_summary,state:'stale'}:null,task_observation:current.task_observation?{...current.task_observation,connection_state:'stale'}:null};
   render();renderReceipts(true);
  }
  observeNotifications(true);badge($('connection'),tr('连接已断开'),'unavailable');$('notice').classList.add('attention');$('notice').textContent=tr('本地服务暂不可用，正在自动重试。显示的记录并非实时，实际 CLI 不受影响。');
 }
 setTimeout(refresh,1000);
}
if(demoMode){
 document.body.dataset.demo='true';$('demoBanner').hidden=false;
 document.title=tr('CLI Graph · 演示模式（模拟数据）');
 document.querySelector('.receipt-flow-note').textContent=tr('本演示模拟发送和接收的回执序列。真实模式需要经过明确验证的回执，系统启动关系不等于任务传递。');
 new ResizeObserver(()=>document.body.style.setProperty('--demo-height',Math.ceil($('demoBanner').getBoundingClientRect().height)+'px')).observe($('demoBanner'));
 current=demoSnapshot();render();$('receiptFlowPanel').open=true;
 $('demoReplay').addEventListener('click',()=>{current=demoSnapshot();render();$('receiptFlowPanel').open=true;});
 setInterval(()=>{renderReceiptFlow();if(!$('page-tasks').hidden)renderReceipts();},1000);
}else refresh();
