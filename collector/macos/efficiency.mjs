// Per rollout, in the consent-gated worker only. Never return call IDs, commands,
// output, turn IDs or fingerprints. Count only explicitly paired terminal results.
const valid=x=>typeof x==='string'&&/^[\w.:-]{1,128}$/.test(x);
export function efficiency(hash){
  const summary={started:0,completed:0,failed:0,interrupted:0,duration_ms:0,
    commands:0,errors:0,episodes:0,latest:null};
  const calls=new Set(),turns=new Set();
  let active=null,pending=null,run=[];
  function reset(){pending=null;run=[];if(summary.latest)summary.latest.active=false;}
  function observe(p,at,kind){
    if(kind){
      if(kind==='started'){
        if(!valid(p.turn_id)||turns.has(p.turn_id)){reset();active=null;return;}
        turns.add(p.turn_id);
        active={id:p.turn_id,at};summary.started++;
      }else{
        if(active&&active.id===p.turn_id&&at>=active.at){
          summary[kind]++;
          if(kind==='completed')summary.duration_ms+=at-active.at;
        }
        active=null;
      }
      reset();return;
    }
    if(!active||at<active.at)return;
    if(p.type==='function_call'){
      if(pending)reset(); // interleaved calls cannot prove a consecutive run
      if(!['exec_command','shell_command','shell'].includes(p.name)||!valid(p.call_id)||calls.has(p.call_id)){
        reset();return;
      }
      calls.add(p.call_id);
      let args;
      try{args=JSON.parse(p.arguments);}catch{reset();return;}
      const cmd=args?.cmd??args?.command;
      if(!(typeof cmd==='string'&&cmd.trim()||Array.isArray(cmd)&&cmd.length&&cmd.every(x=>typeof x==='string'))){reset();return;}
      pending={id:p.call_id,at,key:hash('command',p.name,cmd,args.workdir??args.cwd??null)};
      return;
    }
    if(p.type!=='function_call_output'){
      if(p.type?.endsWith?.('_call')||p.type==='custom_tool_call_output')reset();
      return;
    }
    if(!pending||p.call_id!==pending.id||at<pending.at||typeof p.output!=='string'){reset();return;}
    const call=pending;pending=null;
    // Read the tool envelope, never search arbitrary stdout for error strings.
    const match=/^(?:Exit code: |(?:Chunk ID: [\w-]+\r?\n)?Wall time: [\d.]+ seconds\r?\nProcess exited with code )(-?\d{1,5})(?:\r?\n|$)/.exec(p.output);
    if(!match){reset();return;}
    const code=Number(match[1]);
    summary.commands++;
    if(code===0){reset();return;}
    summary.errors++;
    const prev=run.at(-1);
    if(prev&&(prev.key!==call.key||prev.code!==code||at<prev.at||at-prev.at>300000))reset();
    run.push({key:call.key,code,at});
    while(at-run[0].at>300000)run.shift();
    if(run.length>=3){
      if(!summary.latest?.active)summary.episodes++;
      summary.latest={count:run.length,code,at,span_ms:at-run[0].at,active:true};
    }else if(summary.latest)summary.latest.active=false;
  }
  return {observe,summary,reset};
}

// Age warnings even if the worker has not produced a new snapshot yet.
export function liveInsights(sample,now=Date.now()){
  if(!sample||now<sample.at||now-sample.at>15000)return null;
  const rows=sample.rows.map(row=>({...row,warning:!!row.latest?.active&&
    now>=row.latest.at&&now-row.latest.at<=120000}));
  const warnings=rows.filter(r=>r.warning).length;
  const overlap=sample.overlap;
  const count=overlap?.conflicts.length??0;
  return {...sample,rows,warnings,overlap:overlap&&{...overlap,count,conflicts:overlap.conflicts.slice(0,20)}};

}
