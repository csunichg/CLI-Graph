// Explicit opt-in CLI integration for a user's existing orchestrator.
// Usage: node scripts/receipt-run.mjs --from local-controller --to dsh --confirm-run -- node <official-bin> --version
import {createReceiptClient} from './receipt-client.mjs';
import {runReceiptCommand} from './receipt-command.mjs';
import {createInterface} from 'node:readline/promises';
const args=process.argv.slice(2);let from=null,to=null,confirmed=false,ask=false,argv=null;
try{
 for(let i=0;i<args.length;i++){
  const a=args[i];
  if(a==='--'){argv=args.slice(i+1);break;}
  if(a==='--from'&&from===null&&i+1<args.length)from=args[++i];
  else if(a==='--to'&&to===null&&i+1<args.length)to=args[++i];
  else if(a==='--confirm-run'&&!confirmed)confirmed=true;
  else if(a==='--require-approval'&&!ask)ask=true;
  else throw Error('INVALID_RECEIPT_RUN_OPTION');
 }
 if(!confirmed||!argv?.length||!from||!to)throw Error('USAGE: --from <actor> --to <actor> --confirm-run [--require-approval] -- <executable> <args>');
 if(ask&&!process.stdin.isTTY)throw Error('INTERACTIVE_APPROVAL_REQUIRES_TERMINAL');
 const client=createReceiptClient({origin:process.env.CLI_GRAPH_RECEIPT_ORIGIN,capability:process.env.CLI_GRAPH_RECEIPT_CAPABILITY,from,to});
 const approve=ask?async()=>{const rl=createInterface({input:process.stdin,output:process.stderr});try{return (await rl.question('Execute this explicitly selected worker command? Type YES to approve: '))==='YES';}finally{rl.close();}}:null;
 const r=await runReceiptCommand({client,from,to,argv,confirmed:true,approval:approve,deliver:result=>new Promise((resolve,reject)=>process.stderr.write('CLI Graph worker result: '+result.state+' (exit '+(result.exitCode??'none')+')\n',e=>e?reject(e):resolve()))});
 if(!r.trackingComplete)console.error('CLI Graph receipt connection lost; the command was not repeated. Result shown locally only.');
 process.exitCode=r.state==='completed'?0:(Number.isInteger(r.exitCode)&&r.exitCode>0?r.exitCode:1);
}catch(e){console.error('CLI_GRAPH_RECEIPT_RUN_FAILED '+(e.code&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'CHECK_LOCAL_CAPABILITY_AND_EXPLICIT_COMMAND'));process.exitCode=1;}
