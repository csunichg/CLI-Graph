// Explicit opt-in integration: installs official public packages ONLY in a new
// isolated test folder. No login, model tasks, real sessions or global config.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {ConsumerSetup} from '../modules/consumer-setup.mjs';import {readOnlyCliCatalog} from '../modules/cli-help.mjs';
const [flag,...ids]=process.argv.slice(2);assert.equal(flag,'--confirm-test');assert.ok(ids.length&&ids.every(id=>['codex','dsh','kimi-code','minimax-code'].includes(id)));
const base=path.resolve('build');fs.mkdirSync(base,{recursive:true});const root=fs.mkdtempSync(path.join(base,'consumer-official-test-'));
const setup=new ConsumerSetup(root,{catalog:()=>readOnlyCliCatalog({pathValue:''})});setup.start();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function untilDone(){let last=null;for(let i=0;i<720;i++){const job=setup.snapshot().job;if(job?.state!==last){last=job?.state;console.log(JSON.stringify({id:job?.id,version:job?.version,state:job?.state,error:job?.error??null}));}if(job&&!setup.job.running)return job;await sleep(1000);}throw Error('TEST_JOB_TIMEOUT');}
for(const id of ids){
 try{
  const plan=await setup.prepare(id);console.log(JSON.stringify({id,version:plan.version,release_channel:plan.release_channel,compatible:plan.compatible}));if(!plan.key)continue;
  setup.begin(plan.key);const installed=await untilDone();if(installed.state!=='installed_not_executed')continue;
  const record=setup.snapshot().entries.find(e=>e.id===id)?.installed.find(x=>x.version===plan.version);
  assert.equal(record?.launcher,true);
  setup.verify(id,plan.version);const checked=await untilDone();console.log(JSON.stringify({id,version:plan.version,local_install:true,launcher:record.launcher,verify_status:checked.state,model_calls:0}));
 }catch(e){console.log(JSON.stringify({id,error:String(e.message).slice(0,120)}));}
}
