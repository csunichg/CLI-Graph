// Presentation only. Never alters OS evidence or infers task delegation.
export const VENDORS=['codex','kimi-code','minimax-code'];
export const NW=225,NH=76,MAX_ROWS=3;
export function processView(nodes,edges,{raw=false}={}){
 const byId=new Map(nodes.map(n=>[n.id,n])),folded=new Map(),byRuntime=new Map(),incomingById=new Map(),outgoingById=new Map();
 for(const e of edges){if(e.kind!=='process_ancestry'||e.confidence!=='confirmed'||e.status!=='observed')continue;
  if(!outgoingById.has(e.from))outgoingById.set(e.from,[]);outgoingById.get(e.from).push(e);
  incomingById.set(e.to,(incomingById.get(e.to)||0)+1);
 }
 for(const n of nodes){
  if(n.runtime_role!=='codex_launcher'||n.status!=='observed')continue;
  const out=outgoingById.get(n.id)||[],incoming=incomingById.get(n.id)||0;
  if(out.length!==1||incoming!==0)continue;
  const e=out[0],child=byId.get(e.to);
  if(!child||child.status!=='observed'||child.harness!=='codex'||!['codex_native','codex_exec'].includes(child.runtime_role)||e.os_path?.length!==2)continue;
  folded.set(n.id,child.id);byRuntime.set(child.id,{launcher:n,edge:e});
 }
 const rawCount=nodes.filter(n=>n.status==='observed').length,services=nodes.filter(n=>n.status==='observed'&&n.runtime_role==='codex_app_server').length,launchers=nodes.filter(n=>n.status==='observed'&&n.runtime_role==='codex_launcher').length;
 const visible=raw?nodes:nodes.filter(n=>!folded.has(n.id)),ids=new Set(visible.map(n=>n.id));
 return {nodes:visible,edges:edges.filter(e=>ids.has(e.from)&&ids.has(e.to)),folded,byRuntime,rawCount,services,runtimeCount:rawCount-services-launchers,unresolvedLaunchers:launchers-folded.size};
}
/** A card always has readable dimensions. Add columns, never a zoom transform.
 * Each vendor keeps its lane; up to 3 rows per column, then extend to the right. */
export function graphLayout(nodes,availableWidth,enabled=VENDORS){
 const padding=24,gap=58,groupGap=64,top=52,pitch=NH+30,bottom=30;
 const active=[...new Set(enabled)].filter(h=>typeof h==='string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(h));
 const groups=active.map(h=>{
  const items=nodes.filter(n=>n.harness===h).sort((a,b)=>(b.status==='observed')-(a.status==='observed')||(a.runtime_role==='codex_app_server')-(b.runtime_role==='codex_app_server')||a.first_seen_ms-b.first_seen_ms||a.id.localeCompare(b.id));
  const cols=Math.max(1,Math.ceil(items.length/MAX_ROWS));
  return {h,items,cols,width:cols*NW+(cols-1)*gap};
 });
 const natural=2*padding+groups.reduce((sum,g)=>sum+g.width,0)+Math.max(0,groups.length-1)*groupGap;
 const width=Math.max(Math.ceil(availableWidth||0),natural);
 const extra=Math.max(0,width-natural);
 const spacing=groupGap+(groups.length>1?extra/(groups.length-1):0);
 const positions=new Map(),lanes=[];
 let x=padding+(groups.length===1?extra/2:0),rows=0;
 for(const g of groups){
  lanes.push({h:g.h,x,width:g.width});
  rows=Math.max(rows,Math.min(MAX_ROWS,g.items.length));
  g.items.forEach((n,i)=>{const col=Math.floor(i/MAX_ROWS),row=i%MAX_ROWS;positions.set(n.id,{h:g.h,col,row,x:x+col*(NW+gap),y:top+row*pitch});});
  x+=g.width+spacing;
 }
 const height=Math.max(260,top+Math.max(1,rows)*NH+Math.max(0,rows-1)*30+bottom);
 return {width,height,positions,lanes,naturalWidth:natural,overflow:natural>availableWidth};
}
/** Arrows crossing a column use the gap above the row, not an intermediate card. */
export function edgePath(a,b,w=NW,h=NH,spansIntermediate=Math.abs(a.x-b.x)>w+150){
 if(a.x===b.x){const x=a.x+w,ay=a.y+h/2,by=b.y+h/2;return 'M '+x+' '+ay+' C '+(x+43)+' '+ay+' '+(x+43)+' '+by+' '+x+' '+by;}
 const dir=b.x>a.x?1:-1,ax=a.x+(dir===1?w:0),bx=b.x+(dir===1?0:w);
 if(spansIntermediate){
  const ay=a.y+18,by=b.y+18,y=Math.min(a.y,b.y)-13,room=Math.min(45,(Math.abs(b.x-a.x)-w)/5),first=ax+dir*room,last=bx-dir*room;
  return 'M '+ax+' '+ay+' C '+first+' '+ay+' '+first+' '+y+' '+first+' '+y+' L '+last+' '+y+' C '+last+' '+y+' '+last+' '+by+' '+bx+' '+by;
 }
 const ay=a.y+h/2,by=b.y+h/2,mid=(ax+bx)/2;
 return 'M '+ax+' '+ay+' C '+mid+' '+ay+' '+mid+' '+by+' '+bx+' '+by;
}
export function spansColumn(a,b,positions){
 const lo=Math.min(a.x,b.x),hi=Math.max(a.x,b.x);
 return [...positions.values()].some(p=>p.x>lo&&p.x<hi);
}
/** A live observation of a new OS relationship is NOT evidence of data/task transfer. */
export function isFreshRelation(e,mode,now){
 return (mode==='live_windows'||mode==='live_linux')&&e.kind==='process_ancestry'&&e.confidence==='confirmed'&&e.status==='observed'&&Number.isFinite(e.first_seen_ms)&&Number.isFinite(now)&&now>=e.first_seen_ms&&now-e.first_seen_ms<5000;
}


/** Obstacle-aware visual routing only: never adds/merges semantic edges.
 * Stable distinct ports and channels keep fan-out readable. The path is
 * orthogonal outside cards, with short rounded corners. All alternatives
 * leave a clearance from other node rectangles before a score is considered.
 */
const ROUTE_CLEAR=8,ROUTE_STUBS=[12,16,20],ROUTE_PAIRS=[[12,12],[16,16],[20,20],[12,20],[20,12]];
function routePoints(points){
 const dedup=[];
 for(const p of points){const last=dedup.at(-1);if(last&&last.x===p.x&&last.y===p.y)continue;
  if(dedup.length>1){const a=dedup.at(-2),b=last;
   if((a.x===b.x&&b.x===p.x&&(b.y-a.y)*(p.y-b.y)>=0)||(a.y===b.y&&b.y===p.y&&(b.x-a.x)*(p.x-b.x)>=0)){dedup[dedup.length-1]=p;continue;}
  }dedup.push(p);
 }return dedup;
}
function segments(points){return points.slice(1).map((p,i)=>[points[i],p]);}
function segmentHits(a,b,rect,clear=ROUTE_CLEAR){
 const left=rect.x-clear,right=rect.x+NW+clear,top=rect.y-clear,bottom=rect.y+NH+clear;
 if(a.x===b.x)return a.x>left&&a.x<right&&Math.max(a.y,b.y)>top&&Math.min(a.y,b.y)<bottom;
 if(a.y===b.y)return a.y>top&&a.y<bottom&&Math.max(a.x,b.x)>left&&Math.min(a.x,b.x)<right;
 return true;
}
function overlapCost([a,b],[c,d]){
 const h=a.y===b.y,k=c.y===d.y;
 const range=(u,v,x,y)=>Math.max(0,Math.min(Math.max(u,v),Math.max(x,y))-Math.max(Math.min(u,v),Math.min(x,y)));
 if(h&&k&&Math.abs(a.y-c.y)<4)return range(a.x,b.x,c.x,d.x)*1.8;
 if(!h&&!k&&Math.abs(a.x-c.x)<4)return range(a.y,b.y,c.y,d.y)*1.8;
 if(h!==k){const [u,v,w,z]=h?[a,b,c,d]:[c,d,a,b];if(w.x>Math.min(u.x,v.x)&&w.x<Math.max(u.x,v.x)&&u.y>Math.min(w.y,z.y)&&u.y<Math.max(w.y,z.y))return 55;}
 return 0;
}
function roundedPath(points){
 let d='M '+points[0].x+' '+points[0].y;
 const advance=(a,b,r)=>({x:a.x+Math.sign(b.x-a.x)*r,y:a.y+Math.sign(b.y-a.y)*r});
 for(let i=1;i<points.length-1;i++){
  const a=points[i-1],b=points[i],c=points[i+1],r=Math.min(8,(Math.abs(b.x-a.x)+Math.abs(b.y-a.y))/2,(Math.abs(c.x-b.x)+Math.abs(c.y-b.y))/2);
  const s=advance(b,a,r),t=advance(b,c,r);
  d+=' L '+s.x+' '+s.y+' Q '+b.x+' '+b.y+' '+t.x+' '+t.y;
 }const end=points.at(-1);return d+' L '+end.x+' '+end.y;
}
export function routeEdgePaths(edges,positions){
 const entries=edges.filter(e=>positions.has(e.from)&&positions.has(e.to)&&e.from!==e.to).map(e=>{
  const a=positions.get(e.from),b=positions.get(e.to),same=a.x===b.x;
  const side=same?1:b.x>a.x?1:-1;
  return {e,a,b,same,fromSide:side,toSide:same?side:-side};
 });
 const groups=new Map();
 for(const r of entries)for(const end of ['from','to']){
  const id=r.e[end],side=r[end+'Side'],key=id+':'+side;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push({r,end,other:end==='from'?r.b:r.a,self:end==='from'?r.a:r.b});
 }
 for(const group of groups.values()){
  group.sort((u,v)=>u.other.y-v.other.y||Math.abs(v.other.x-v.self.x)-Math.abs(u.other.x-u.self.x)||String(u.r.e.id).localeCompare(String(v.r.e.id))||u.end.localeCompare(v.end));
  group.forEach(({r,end},i)=>{const step=Math.min(10,42/Math.max(1,group.length-1));r[end+'Y']=Math.round((end==='from'?r.a.y:r.b.y)+NH/2+(i-(group.length-1)/2)*step);});
 }
 // Near edges laid first. Longer edges choose non-overlapping corridors around
 // already routed strokes rather than sharing a horizontal trunk falsely.
 const ordered=entries.sort((u,v)=>(Math.abs(u.a.x-u.b.x)+Math.abs(u.a.y-u.b.y))-(Math.abs(v.a.x-v.b.x)+Math.abs(v.a.y-v.b.y))||String(u.e.id).localeCompare(String(v.e.id)));
 const prior=[],out=new Map(),all=[...positions.entries()];
 for(const r of ordered){
  const {e,a,b,same,fromSide,toSide}=r;
  const A={x:a.x+(fromSide>0?NW:0),y:r.fromY},B={x:b.x+(toSide>0?NW:0),y:r.toY};
  const others=all.filter(([id])=>id!==e.from&&id!==e.to).map(([,p])=>p);
  const candidates=[];
  if(same){
   for(const s of ROUTE_STUBS){const x=A.x+fromSide*s;candidates.push([A,{x,y:A.y},{x,y:B.y},B]);}
  }else{
   const rows=new Set([A.y,B.y]);
   for(const [,p] of all){rows.add(p.y-13);rows.add(p.y+NH+13);}
   for(const [sa,sb] of ROUTE_PAIRS){
    const x=A.x+fromSide*sa,z=B.x+toSide*sb;
    if((z-x)*fromSide<0)continue;
    for(const y of rows)candidates.push([A,{x,y:A.y},{x,y},{x:z,y},{x:z,y:B.y},B]);
   }
  }
  let best=null,score=Infinity;
  const segmentCache=new Map();
  // Each edge has a small set of repeated candidate segments. Cache both
  // rectangle clearance and overlap penalties instead of rescanning every
  // segment for each candidate. No private data or semantic inference.
  function segmentScore(line){
   const [p,q]=line,k=p.x+','+p.y+'|'+q.x+','+q.y;
   if(segmentCache.has(k))return segmentCache.get(k);
   let cost=Infinity;
   if(!others.some(rect=>segmentHits(p,q,rect))){
    cost=Math.abs(p.x-q.x)+Math.abs(p.y-q.y);
    for(const previous of prior)cost+=overlapCost(line,previous);
   }
   segmentCache.set(k,cost);return cost;
  }
  for(const candidate of candidates){
   const points=routePoints(candidate),ss=segments(points);
   let cost=Math.max(0,points.length-2)*10;
   for(const line of ss){cost+=segmentScore(line);if(cost>=score)break;}
   if(cost<score){score=cost;best=points;}
  }
  // Layout corridors are always present for the fixed-size lanes. Preserve
  // evidence in an unexpected invalid layout rather than silently deleting it.
  if(!best){out.set(e.id,{d:edgePath(a,b,NW,NH,spansColumn(a,b,positions)),points:null,fallback:true});continue;}
  prior.push(...segments(best));
  const nearCurve=!same&&Math.abs(A.y-B.y)<=24&&best.length<=4&&!others.some(p=>Math.max(A.x,B.x)>p.x-ROUTE_CLEAR&&Math.min(A.x,B.x)<p.x+NW+ROUTE_CLEAR&&Math.max(A.y,B.y)>p.y-ROUTE_CLEAR&&Math.min(A.y,B.y)<p.y+NH+ROUTE_CLEAR);
  const mid=(A.x+B.x)/2,d=nearCurve?'M '+A.x+' '+A.y+' C '+mid+' '+A.y+' '+mid+' '+B.y+' '+B.x+' '+B.y:roundedPath(best);
  out.set(e.id,{d,points:best,fallback:false});
 }return out;
}

// Empty-state classification uses observable evidence, never infers a CLI is
// uninstalled from a missing process. UI actions are explicit and reversible.
export function graphEmptyState({paused=false,disconnected=false,replay=false,health='unknown',enabledAdapters=null,observedNodes=0,filteredNodes=0,cliCatalog=null}={}){
 if(paused)return 'paused';
 if(disconnected||health==='unavailable')return 'disconnected';
 if(replay)return filteredNodes>0?'filtered':'replay';
 if(enabledAdapters===0)return 'no_adapters';
 if(filteredNodes>0)return 'filtered';
 if(health!=='ready'&&health!=='degraded')return 'unavailable';
 if(observedNodes===0&&Array.isArray(cliCatalog)&&cliCatalog.length>0&&cliCatalog.every(x=>x?.launcher_status==='launcher_not_found_on_path'))return 'no_tools';
 return 'waiting';
}

// Collapse a confirmed OS-ancestry subtree for display only. A node with
// multiple incoming confirmed edges is ambiguous; no branch hides it or its
// descendants. A cycle invalidates the attempted collapse, rather than inventing
// an ancestry. Never synthesize bypass edges when descendants are hidden.
export function confirmedDescendants(nodes,edges,root){
 const ids=new Set(nodes.map(n=>n.id));if(!ids.has(root))return new Set();
 const incoming=new Map(),outgoing=new Map();
 for(const e of edges){
  if(e.kind!=='process_ancestry'||e.confidence!=='confirmed'||e.status!=='observed'||!ids.has(e.from)||!ids.has(e.to)||e.from===e.to)continue;
  if(!incoming.has(e.to))incoming.set(e.to,new Set());incoming.get(e.to).add(e.from);
  if(!outgoing.has(e.from))outgoing.set(e.from,new Set());outgoing.get(e.from).add(e.to);
 }
 const seen=new Set([root]),pending=[root];while(pending.length){
  const parent=pending.pop();for(const child of outgoing.get(parent)||[]){
   if(child===root)return new Set();
   if(incoming.get(child)?.size!==1)continue;
   if(seen.has(child))return new Set();seen.add(child);pending.push(child);
  }
 }
 seen.delete(root);return seen;
}
export function collapseProcessSubtrees(nodes,edges,roots){
 const hidden=new Set(),counts=new Map();if(roots.size===0)return {nodes,edges,hidden,counts};
 for(const id of roots){const descendants=confirmedDescendants(nodes,edges,id);if(descendants.size){counts.set(id,descendants.size);for(const child of descendants)hidden.add(child);}}
 // Root cycles are rejected by confirmedDescendants. A nested selected root
 // may be hidden under its ancestor; restoring either view never creates links.
 const visible=nodes.filter(n=>!hidden.has(n.id)),ids=new Set(visible.map(n=>n.id));
 return {nodes:visible,edges:edges.filter(e=>ids.has(e.from)&&ids.has(e.to)),hidden,counts};
}
/** Group only the observed node cards already in the filtered view.
 * No synthetic aggregated edges, task counts or inferred identities. */
export function processOverview(nodes){
 const groups=new Map();for(const n of nodes){if(typeof n.harness!=='string')continue;let g=groups.get(n.harness);if(!g){g={harness:n.harness,count:0,observed:0,other:0};groups.set(n.harness,g);}g.count++;if(n.status==='observed')g.observed++;else g.other++;}
 return [...groups.values()].sort((a,b)=>b.count-a.count||a.harness.localeCompare(b.harness));
}
