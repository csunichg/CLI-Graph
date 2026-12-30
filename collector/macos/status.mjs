// The desktop pipe receives only fixed states and counts, even in detailed mode.
export function menuStatus(s){
  if(s.monitor_control?.paused)return 'GRAPH_STATUS paused 0 0 0 0';
  const streams=s.process_streams??[],insights=s.mac_efficiency;
  const count=streams.reduce((sum,stream)=>sum+stream.nodes.filter(n=>n.status==='observed').length,0);
  const mode=s.session_feed?.health==='disabled'?'basic':insights?'detailed':'waiting';
  const health=streams[0]?.health;
  const state=health==='ready'?mode:health==='degraded'?mode+'-partial':mode+'-offline';
  return ['GRAPH_STATUS',state,count,insights?.warnings??0,insights?.overlap?.writers??0,insights?.overlap?.count??0].join(' ');
}
