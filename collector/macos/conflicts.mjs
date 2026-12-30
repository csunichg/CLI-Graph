import path from 'node:path';

const windowMs=5*60*1000;
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const validPath=x=>typeof x==='string'&&x.length>0&&x.length<=4096&&!/[\0\r\n]/.test(x);

// Resolve lexically, without opening, statting or traversing any project file.
// Keep fingerprints private to the worker, including on cache hits.
export function patchTracker(initial,hash){
  let cwd=initial,partial=false;
  const pending=new Map(),writes=new Map();
  function record(file,at,id,base){
    if(!validPath(file)||(!path.isAbsolute(file)&&!(validPath(base)&&path.isAbsolute(base))))return;
    const absolute=path.isAbsolute(file)?path.normalize(file):path.resolve(base,file);
    const key=hash('patch-path',absolute);
    const prev=writes.get(key);
    if(prev&&prev.at>=at)return;
    if(!prev&&writes.size>=256){writes.delete(writes.keys().next().value);partial=true;}
    writes.delete(key);
    writes.set(key,{at,id:hash('patch-id',id)});
  }
  function observe(type,p,at){
    if(type==='turn_context'){cwd=p.cwd;return;}
    if(type==='event_msg'&&p.type==='patch_apply_end'&&p.success===true&&
       validId(p.call_id)&&p.changes&&typeof p.changes==='object'&&!Array.isArray(p.changes)){
      for(const [file,change] of Object.entries(p.changes)){
        record(file,at,p.call_id,cwd);
        if(change?.move_path)record(change.move_path,at,p.call_id,cwd);
      }
      return;
    }
    if(type!=='response_item'||!validId(p.call_id))return;
    if(['custom_tool_call','function_call'].includes(p.type)&&p.name==='apply_patch'){
      if(pending.size>=32){pending.clear();partial=true;}
      pending.set(p.call_id,{cwd,at});return;
    }
    if(!['custom_tool_call_output','function_call_output'].includes(p.type))return;
    const call=pending.get(p.call_id);pending.delete(p.call_id);
    if(!call||at<call.at||typeof p.output!=='string')return;
    let text=p.output;
    if(text.startsWith('{')){
      let envelope;
      try{envelope=JSON.parse(text);}catch{return;}
      if(envelope?.metadata?.exit_code!==0||typeof envelope.output!=='string')return;
      text=envelope.output;
    }
    const lines=text.trimEnd().split(/\r?\n/);
    if(lines.shift()!=='Success. Updated the following files:')return;
    for(const line of lines)if(/^[AMD] .+/.test(line))record(line.slice(2),at,p.call_id,call.cwd);
  }
  return {observe,writes,get partial(){return partial;}};
}

export function findConflicts(sources,now){
  const files=new Map(),writers=new Set();
  for(const {session,writes} of sources){
    for(const [file,{at,id}] of writes){
      if(at>now||now-at>=windowMs)continue;
      const events=files.get(file)??new Map();
      // A fork can replay an earlier session's patch. Count a call only once.
      if(!events.has(id))events.set(id,{session,at});
      files.set(file,events);writers.add(session);
    }
  }
  const conflicts=[];
  for(const [file,events] of files){
    if(events.size<2)continue;
    const edits=[...events.values()].sort((a,b)=>b.at-a.at);
    conflicts.push({file:file.slice(0,12),edits});
  }
  conflicts.sort((a,b)=>b.edits[0].at-a.edits[0].at);
  return {writers:writers.size,files:files.size,conflicts};
}
