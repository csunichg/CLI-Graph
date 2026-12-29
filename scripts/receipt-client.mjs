// Small integration helper. The orchestrator must have explicitly received
// the run-scoped receipt capability from the graph owner. Never log it.
// This client never launches a CLI, sends a prompt or grants an approval.
import {randomUUID} from 'node:crypto';
export function createReceiptClient({origin,capability,from,to}){
 const parsed=new URL(origin);
 if(parsed.protocol!=='http:'||parsed.hostname!=='127.0.0.1'||!parsed.port||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash||! /^[a-f0-9]{64}$/.test(capability))throw Error('INVALID_LOCAL_RECEIPT_ENDPOINT');
 const taskId=randomUUID();let sequence=0,pending=false;
 return Object.freeze({taskId,async report(kind,actor){
  if(pending)throw Error('RECEIPT_IN_FLIGHT');
  const v={schema_version:1,task_id:taskId,sequence:sequence+1,from,to,actor,kind};pending=true;
  try{
   const res=await fetch(parsed.origin+'/api/integration/receipt',{method:'POST',redirect:'error',headers:{'X-Receipt-Token':capability,'Content-Type':'application/json'},body:JSON.stringify(v),signal:AbortSignal.timeout(5000)});
   if(!res.ok)throw Error('RECEIPT_REJECTED_'+res.status);
   const result=await res.json();sequence++;return result;
  }finally{pending=false;}
 }});
}
