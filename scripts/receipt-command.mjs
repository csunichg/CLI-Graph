// Optional explicit command-worker adapter. Not launched by the Graph, not
// an HTTP execution endpoint, and not a vendor's independent task attestation.
// The caller chooses a command; its local worker lifecycle is reported as
// metadata only. Command args/output never enter a Graph receipt.
import {spawn} from 'node:child_process';
import path from 'node:path';
const actors=new Set(['local-controller','local-worker','codex','dsh','kimi-code','minimax-code']);
const sensitive=new Set(['CLI_GRAPH_RECEIPT_ORIGIN','CLI_GRAPH_RECEIPT_CAPABILITY','GRAPH_RECEIPT_CAPABILITY','X-RECEIPT-TOKEN','CLI_GRAPH_TOKEN','GRAPH_TOKEN','X-GRAPH-TOKEN']);
export function workerEnvironment(env=process.env){return Object.fromEntries(Object.entries(env).filter(([k])=>!sensitive.has(k.toUpperCase())));}
function checkedArgv(argv){
 if(!Array.isArray(argv)||argv.length<1||argv.length>128||argv.some(x=>typeof x!=='string'||x.length>65536||x.includes('\0'))||!argv[0].length)throw Error('INVALID_EXPLICIT_WORKER_COMMAND');
 if(process.platform==='win32'&&/\.(cmd|bat|ps1)$/i.test(argv[0]))throw Error('WINDOWS_USE_NATIVE_EXE_OR_EXPLICIT_INTERPRETER');
}
export async function runReceiptCommand({client,from,to,argv,cwd=process.cwd(),env=process.env,confirmed=false,approval=null,deliver,stdio='inherit',onChild=null}={}){
 if(confirmed!==true)throw Error('EXPLICIT_COMMAND_CONFIRMATION_REQUIRED');
 checkedArgv(argv);
 if(!client||typeof client.report!=='function'||!actors.has(from)||!actors.has(to)||from===to||typeof deliver!=='function'||approval!==null&&typeof approval!=='function'||onChild!==null&&typeof onChild!=='function'||!path.isAbsolute(cwd))throw Error('INVALID_RECEIPT_WORKER');
 // Pre-execution receipts must succeed before any command runs. A failure
 // after spawn only lowers monitoring coverage; it never kills/repeats it.
 let tracking=true,started=false;
 const pre=async(kind,actor)=>{await client.report(kind,actor);};
 const after=async(kind,actor)=>{if(!tracking)return false;try{await client.report(kind,actor);return true;}catch{tracking=false;return false;}};
 await pre('dispatched',from);await pre('accepted',to); // acknowledgement by this explicit worker adapter.
 if(approval!==null){
  await pre('waiting_approval',to);
  let approved=false,decisionObserved=false;try{approved=await approval()===true;decisionObserved=true;}catch{}
  if(!approved){
   if(decisionObserved)await pre('denied',from);await pre('cancelled',from);
   const result={state:'cancelled',started:false,exitCode:null,signal:null,trackingComplete:true};
   await deliver({...result});await after('result_returned',to);return {...result,trackingComplete:tracking};
  }
  await pre('approved',from);
 }
 let exitCode=null,signal=null,spawnFailed=false;
 try{
  const child=spawn(argv[0],argv.slice(1),{cwd,env:workerEnvironment(env),stdio,shell:false,windowsHide:false});
  // Attach before any event: a tiny command can exit before HTTP completes.
  const spawned=new Promise(resolve=>{child.once('spawn',()=>resolve(true));child.once('error',()=>resolve(false));});
  const closed=new Promise(resolve=>{child.once('close',(code,sig)=>resolve({code,sig}));});
  if(onChild)try{onChild(child);}catch{} // monitoring callback cannot alter launched command
  started=await spawned;spawnFailed=!started;
  if(started)await after('started',to);
  const close=await closed;exitCode=close.code;signal=close.sig;
 }catch{spawnFailed=true;}
 const state=!spawnFailed&&exitCode===0?'completed':'failed';
 await after(state,to);
 const result={state,started,exitCode,signal,trackingComplete:tracking};
 // The caller's delivery callback is the explicit return channel. Do not
 // claim a result returned if delivering the status fails.
 await deliver({...result});await after('result_returned',to);
 return {...result,trackingComplete:tracking};
}
