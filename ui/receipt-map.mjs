// Display-only geometry: input has already passed receiptFlowView's
// two-sided sequence verification. No process/session/workspace joins.
const order=['codex','dsh','kimi-code','minimax-code','local-controller','local-worker'];
const W=620,H=340,RX=72,RY=24;
const point=(cx,cy,dx,dy,margin=0)=>{
 const f=Math.min((RX+margin)/Math.max(Math.abs(dx),1e-9),(RY+margin)/Math.max(Math.abs(dy),1e-9));
 return {x:cx+dx*f,y:cy+dy*f};
};
const n=x=>Number(x.toFixed(2));
export function receiptMap(view){
 const verified=(view?.pairs||[]).filter(p=>order.includes(p.from)&&order.includes(p.to)&&p.from!==p.to&&Number.isSafeInteger(p.count)&&p.count>0&&p.target?.accepted===true);
 const actors=order.filter(a=>verified.some(p=>p.from===a||p.to===a)),positions=new Map();
 actors.forEach((id,i)=>{const theta=actors.length===2?Math.PI+i*Math.PI:Math.PI+i*2*Math.PI/actors.length;positions.set(id,{id,x:n(W/2+218*Math.cos(theta)),y:n(H/2+114*Math.sin(theta))});});
 const pairIds=new Set(verified.map(p=>p.from+'>'+p.to));
 const edges=verified.map(p=>{
  const a=positions.get(p.from),b=positions.get(p.to),dx=b.x-a.x,dy=b.y-a.y,dist=Math.hypot(dx,dy)||1,offset=pairIds.has(p.to+'>'+p.from)?38:0;
  const cx=(a.x+b.x)/2-dy/dist*offset,cy=(a.y+b.y)/2+dx/dist*offset;
  const start=point(a.x,a.y,cx-a.x,cy-a.y,3),end=point(b.x,b.y,cx-b.x,cy-b.y,6);
  return {...p,path:'M '+n(start.x)+' '+n(start.y)+' Q '+n(cx)+' '+n(cy)+' '+n(end.x)+' '+n(end.y)};
 });
 return {width:W,height:H,actorWidth:RX*2,actorHeight:RY*2,nodes:[...positions.values()],edges};
}
