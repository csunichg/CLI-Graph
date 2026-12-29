import {parentPort,workerData} from 'node:worker_threads';
import {downloadOfficialPackage,downloadPlan,officialMetadata} from '../modules/cli-download.mjs';
import {createConsumerLauncher} from '../modules/consumer-launcher.mjs';
import {installPreflight,installOfficialPackage,verifyInstalledPackage} from '../modules/cli-install.mjs';
try{
 const {root,id,version,integrity,mode,proxy,caFile}=workerData;
 if(mode==='install'){
  const plan=downloadPlan(id,version),meta=await officialMetadata(plan);
  if(integrity!==meta.doc.dist.integrity)throw Error('OFFICIAL_METADATA_CHANGED');
  parentPort.postMessage({state:'checking'});
  let pre=await installPreflight({id,version,root});if(!pre.compatible||!pre.disk_ok)throw Error('CLI_DEPENDENCY_PREFLIGHT_FAILED');
  if(!pre.download_verified){parentPort.postMessage({state:'downloading'});const d=await downloadOfficialPackage({id,version,root,confirmed:true,expectedIntegrity:integrity});if(d.integrity!==integrity)throw Error('OFFICIAL_METADATA_CHANGED');}
  parentPort.postMessage({state:'installing'});
  const result=await installOfficialPackage({id,version,root,confirmed:true,expectedIntegrity:integrity,proxy,caFile});
  if(result.integrity!==integrity)throw Error('OFFICIAL_METADATA_CHANGED');
  let launcher=null;try{launcher=createConsumerLauncher(root,id,version);}catch{}
  parentPort.postMessage({state:'installed_not_executed',launcher});
 }else if(mode==='verify'){
  parentPort.postMessage({state:'verifying'});
  const result=verifyInstalledPackage({id,version,root,confirmed:true});parentPort.postMessage({state:result.status});
 }else throw Error('INVALID_WORKER_MODE');
}catch(e){const s=String(e?.message||'');parentPort.postMessage({state:'failed',error:/^[A-Z][A-Z0-9_]{1,95}$/.test(s)?s:'SETUP_UNAVAILABLE'});process.exitCode=1;}
