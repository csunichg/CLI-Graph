// Offline presentation-only sample. No I/O, credentials, account, or filesystem.
// Every identifier and value is generated solely for demonstrating the UI.
import {summarizeUsageSnapshot} from '../telemetry/usage-snapshot.mjs';
import {projectTaskSnapshot} from '../telemetry/task-timeline.mjs';
const key=i=>i.toString(16).padStart(8,'0').padEnd(64,'0');
const vendors=['codex','kimi-code','minimax-code','dsh'];
export function demoSnapshot(now=Date.now()){
 if(!Number.isSafeInteger(now)||now<600000)throw Error('INVALID_DEMO_TIME');
 const spec=[['codex',10001,'codex_native'],['codex',10002,'codex_exec'],['kimi-code',10003,null],['minimax-code',10004,null],['dsh',10005,null]];
 const nodes=spec.map(([h,pid,role],i)=>({id:'demo-node-'+(i+1),harness:h,runtime_role:role,status:'observed',first_seen_ms:now-120000+i*2500,last_seen_ms:now,process:{pid,start_time_us:(now-180000+i*2500)*1000},evidence_refs:['synthetic-demo']}));
 const edges=[{id:'demo-os-edge',from:nodes[0].id,to:nodes[1].id,kind:'process_ancestry',confidence:'confirmed',status:'observed',first_seen_ms:now-110000,last_seen_ms:now,os_path:[nodes[1].id,nodes[0].id],evidence_refs:['synthetic-demo']}];
 // Four illustrated receipts: waiting, newly accepted, returned, and sent only.
 const events=[],tasks=[];
 const add=(i,from,to,steps,times)=>{
  const task_key=key(100+i);const chain=steps.map((kind,j)=>({task_key,from,to,actor:['dispatched','approved','denied','cancelled'].includes(kind)?from:to,kind,sequence:j+1,received_at_ms:now-times[j]}));
  events.push(...chain);tasks.push({task_key,from,to,state:steps.at(-1),sequence:steps.length,first_ms:chain[0].received_at_ms,last_ms:chain.at(-1).received_at_ms});
 };
 add(1,'codex','kimi-code',['dispatched','accepted','started','waiting_approval'],[90000,89000,88000,30000]);
 add(2,'codex','minimax-code',['dispatched','accepted','started'],[3000,2000,1000]);
 add(3,'kimi-code','dsh',['dispatched','accepted','started','completed','result_returned'],[12000,11000,10000,2000,1000]);
 add(4,'minimax-code','dsh',['dispatched'],[15000]);
 const sessions=vendors.map((h,i)=>({id:'demo-session:'+key(200+i),harness:h,status:'observed',phase:['tools','generating','tools','idle'][i],last_seen_ms:now}));
 const observations=vendors.map((harness,i)=>({harness,session_key:key(200+i)}));
 const projectBindings=observations.map((o,i)=>({...o,project_key:key(i<2?501:502),evidence:'explicit_session_workspace'}));
 const timeline=observations.flatMap((o,i)=>[
  {...o,task_key:key(300+i),event_key:key(400+i*2),kind:'started',source_order:1,occurred_at_ms:now-90000+i*1000},
  {...o,task_key:key(300+i),event_key:key(401+i*2),kind:['step_started','waiting_approval','step_started','completed'][i],source_order:2,occurred_at_ms:now-4000+i*1000}
 ]);
 const tasksView=projectTaskSnapshot({events:timeline,projectBindings,observations,enabledModules:vendors,capableModules:vendors,observed_at_ms:now});
 const values=[[8200,2200,3400],[3100,900,null],[2300,700,1000],[750,250,null]];
 const usageRows=observations.map((o,i)=>({...o,response_key:key(600+i),model_key:key(700+i),end_ms:now-15000+i*1000,input:values[i][0],output:values[i][1],cache_read:values[i][2],cache_write:null,reasoning:null}));
 // The same grouping code as live observations, but only over synthetic
 // records. Only DSH has an explicit response-to-turn relationship here.
 const usage=summarizeUsageSnapshot(usageRows,vendors,false,{tasks:tasksView.tasks,projectBindings,taskBindings:[{...observations[3],response_key:key(603),task_key:key(303),evidence:'explicit_response_turn'}],observedAtMs:now});
 return {mode:'demo',evidence_class:'synthetic_demo',timestamp_ms:now,
  process_streams:[{health:'ready',context:{source:'synthetic-demo'},nodes,edges}],
  session_feed:{health:'ready',nodes:sessions},
  module_catalog:vendors.map(id=>({id,enabled:true,kind:id==='codex'?'builtin':'dlc'})),
  resource_summary:{source:'synthetic_demo',state:'observed_partial',clock:'native_monotonic',cpu_scope:'one_logical_cpu',memory_scope:'resident_working_set_not_unique',observed_at_ms:now,eligible_by_module:{codex:2,dsh:1,'kimi-code':1,'minimax-code':1},rows:nodes.map((n,i)=>({...n.process,harness:n.harness,cpu_percent:[4.2,12.5,1.1,0,null][i],resident_bytes:[420,175,250,180,null][i]===null?null:[420,175,250,180,0][i]*1024*1024}))},
  task_receipts:{state:'enabled',retention:'memory_only',evidence:'synthetic_demo',tasks,events},
  task_observation:{...tasksView,connection_state:'current'},
  usage_summary:usage,
  project_preferences:{enabled:false,aliases:[{project_key:key(501),alias:'示例项目 A'},{project_key:key(502),alias:'示例项目 B'}]},
  diagnostic_log:{clear_supported:false,entries:[{code:'collector_start',module_id:'codex',level:'info',last_ms:now-90000,repeat:1},{code:'usage_partial',module_id:'kimi-code',level:'warning',last_ms:now-12000,repeat:1}]},
  monitor_control:{supported:false,paused:false},history_retention:{enabled:false}};
}
