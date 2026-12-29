import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {ConsumerSetup,resolveLatest} from '../modules/consumer-setup.mjs';
import {readOnlyCliCatalog} from '../modules/cli-help.mjs';
import {createConsumerLauncher} from '../modules/consumer-launcher.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
const digest='sha512-'+Buffer.alloc(64,7).toString('base64');
const missing=()=>readOnlyCliCatalog({pathValue:''});
const temporary=()=>fs.mkdtempSync(path.join(os.tmpdir(),'consumer-setup-'));
function metadata(id='codex',version='0.180.0',integrity=digest){
 const row=missing().clis.find(c=>c.id===id),basename=row.package.split('/').at(-1);
 return {name:row.package,version,dist:{integrity,tarball:'https://registry.npmjs.org/'+row.package+'/-/'+basename+'-'+version+'.tgz'}};
}
const fetchFor=(doc,seen=[])=>async(url,opts)=>{seen.push(url);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');return new Response(JSON.stringify(doc),{status:200});};
const check=async()=>({compatible:true,disk_ok:true,engine_ok:true,os_ok:true,arch_ok:true,engine_range:'>=22',node_version:'v24.24.0'});
test('official latest lookup is fixed, bounded and revalidated exactly',async()=>{
 const seen=[],r=await resolveLatest('codex',fetchFor(metadata(),seen));
 assert.deepEqual(seen,['https://registry.npmjs.org/%40openai%2Fcodex/latest','https://registry.npmjs.org/%40openai%2Fcodex/0.180.0']);
 assert.equal(r.version,'0.180.0');assert.equal(r.integrity,digest);
 await assert.rejects(()=>resolveLatest('arbitrary',fetchFor(metadata())),/UNKNOWN_CLI/);
 await assert.rejects(()=>resolveLatest('codex',fetchFor({...metadata(),name:'bad'})),/OFFICIAL_PACKAGE_IDENTITY_MISMATCH/);
 const rc=await resolveLatest('dsh',fetchFor(metadata('dsh','0.4.0-rc.1')));assert.equal(rc.release_channel,'prerelease');
});
test('welcome is read-only; one-use version-bound plan must be explicitly confirmed; no install before confirmation',async()=>{
 const root=temporary();const seen=[];let worker,clock=1000,starts=0;
 try{
  const s=new ConsumerSetup(root,{catalog:missing,fetchFn:fetchFor(metadata(),seen),clock:()=>clock,preflight:check,onStart:()=>starts++,workerFactory:opts=>(worker=opts,{})});
  assert.equal(s.snapshot().started,false);assert.equal(seen.length,0);assert.equal(fs.readdirSync(root).length,0);
  await assert.rejects(()=>s.prepare('codex'),/SETUP_BUSY_OR_NOT_STARTED/);
  s.start();assert.equal(starts,1);s.start();assert.equal(starts,1);assert.equal(seen.length,0);
  const p=await s.prepare('codex');assert.ok(p.key);assert.equal(p.compatible,true);assert.equal(p.integrity,undefined);assert.equal(worker,undefined);
  assert.throws(()=>s.begin('bad'),/CONFIRMATION/);assert.throws(()=>s.begin('0'.repeat(64)),/PLAN_EXPIRED/);
  const p2=await s.prepare('codex');clock+=5*60*1000+1;assert.throws(()=>s.begin(p2.key),/PLAN_EXPIRED/);
  const p3=await s.prepare('codex');const job=s.begin(p3.key);assert.equal(job.version,'0.180.0');assert.equal(worker.integrity,digest);assert.equal(worker.mode,'install');assert.throws(()=>s.begin(p3.key),/BUSY/);
  worker.onMessage({state:'downloading'});assert.equal(s.snapshot().job.state,'downloading');
  worker.onMessage({state:'installed_not_executed'});worker.onDone(null);assert.equal(s.snapshot().job.state,'installed_not_executed');assert.throws(()=>s.begin(p3.key),/PLAN_EXPIRED/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('incompatible runtime and detected existing CLI do not create install permission',async()=>{
 const root=temporary();try{
  let calls=0;
  const s=new ConsumerSetup(root,{catalog:missing,fetchFn:fetchFor(metadata()),preflight:async()=>({...await check(),compatible:false,disk_ok:false}),workerFactory:()=>{calls++;}});
  s.start();const p=await s.prepare('codex');assert.equal(p.key,null);assert.equal(p.compatible,false);assert.equal(calls,0);
  const s2=new ConsumerSetup(root,{catalog:()=>({...missing(),clis:missing().clis.map(e=>({...e,launcher_status:'launcher_found_version_unverified'}))}),fetchFn:()=>{throw Error('NETWORK_NOT_ALLOWED');},preflight:check});
  s2.start();await assert.rejects(()=>s2.prepare('codex'),/CLI_ALREADY_FOUND/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('consumer install routes disabled in professional mode and require same-origin access and exact empty request',async()=>{
 const root=temporary();let worker=null,app;const provider={start(){},stop(){},snapshot(){return {mode:'live_linux',process_streams:[],session_feed:{health:'disabled',nodes:[]}};}};
 try{
  app=await startGraphServer(provider);const q=await fetch(app.origin+'/api/consumer/start',{method:'POST',headers:{Origin:app.origin,'X-Graph-Token':app.token}});assert.equal(q.status,404);await app.stop();
  const setup=new ConsumerSetup(root,{catalog:missing,fetchFn:fetchFor(metadata()),preflight:check,workerFactory:x=>(worker=x,{})});
  app=await startGraphServer(provider,{consumerSetup:setup});
  const post=(r,h={Origin:app.origin,'X-Graph-Token':app.token},body)=>fetch(app.origin+'/api/consumer/'+r,{method:'POST',headers:h,...(body?{body}:{})});
  assert.equal((await post('start',{})).status,403);assert.equal((await post('start',{Origin:app.origin,'X-Graph-Token':app.token},'x')).status,400);
  assert.equal((await post('prepare/codex')).status,409);
  assert.equal((await post('start')).status,200);assert.equal((await post('prepare/shell')).status,404);
  const res=await post('prepare/codex');assert.equal(res.status,200);const p=await res.json();assert.equal(worker,null);
  assert.equal((await post('install/'+p.key,{Origin:'http://evil.invalid','X-Graph-Token':app.token})).status,403);
  assert.equal((await post('install/'+p.key)).status,200);assert.ok(worker);worker.onMessage({state:'failed',error:'secret /private/token'});assert.equal(setup.snapshot().job.error,'SETUP_UNAVAILABLE');
  assert.equal((await post('verify/codex/0.180.0')).status,409);assert.equal((await post('open/codex/0.180.0')).status,409);
 }finally{await app?.stop();fs.rmSync(root,{recursive:true,force:true});}
});
test('local launcher is inert, exact vendor/version and does not replace existing files',()=>{
 const root=temporary();try{
  const target=path.join(root,'data','cli-runtime','codex','0.180.0');fs.mkdirSync(target,{recursive:true});
  const file=createConsumerLauncher(root,'codex','0.180.0');const body=fs.readFileSync(path.join(target,file),'utf8');assert.match(body,/consumer-run\.mjs/);assert.match(body,/codex 0\.180\.0/);
  assert.throws(()=>createConsumerLauncher(root,'codex','0.180.0'),/EEXIST/);
  assert.throws(()=>createConsumerLauncher(root,'codex','0.1.0&calc'),/SELECT_OFFICIAL_PACKAGE/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('start enables only verified installed or bundled matching observation modules; optional unrecognized tools stay untouched',()=>{
 const outer=temporary();try{
  const root=path.join(outer,'core'),packages=path.join(outer,'process-dlc');fs.mkdirSync(root);fs.mkdirSync(packages);
  const descriptor=path.resolve(fs.existsSync('dist/dlc/dsh-0.1.0.dlc.json')?'dist/dlc/dsh-0.1.0.dlc.json':'../process-dlc/dsh-0.1.0.dlc.json');
  // The source tree includes the Linux digest-pinned fixture distribution.
  if(process.platform!=='linux')return;
  fs.copyFileSync(descriptor,path.join(packages,'dsh-0.1.0.dlc.json'));
  const seen=[],catalog=()=>({...missing(),clis:missing().clis.map(e=>({...e,launcher_status:e.id==='dsh'?'launcher_found_version_unverified':e.launcher_status}))});
  const s=new ConsumerSetup(root,{catalog,enableModule:id=>seen.push(id),onStart:()=>seen.push('started')});
  assert.equal(fs.existsSync(path.join(root,'data')),false);
  s.start();assert.deepEqual(seen,['dsh','started']);assert.equal(fs.existsSync(path.join(root,'data','modules','dsh.dlc.json')),true);
  assert.throws(()=>s.enable('kimi-code'),/OPTIONAL_MODULE_NOT_AVAILABLE/);
 }finally{fs.rmSync(outer,{recursive:true,force:true});}
});
test('consumer network inherits only explicit credential-free proxy and safe known environment, never npm credentials',async()=>{
 const {consumerNetwork}=await import('../modules/consumer-setup.mjs');
 const a=consumerNetwork({HTTPS_PROXY:'http://user:secret@example.invalid:8888',HTTP_PROXY:'http://127.0.0.1:9999',NPM_TOKEN:'secret-token',NODE_OPTIONS:'--require /tmp/malicious',PATH:'/bin'});
 assert.equal(a.proxy,'http://127.0.0.1:9999/');assert.equal(a.workerEnv.NODE_USE_ENV_PROXY,'1');assert.ok(!JSON.stringify(a).includes('secret'));assert.ok(!Object.hasOwn(a.workerEnv,'NODE_OPTIONS'));
 const b=consumerNetwork({HTTPS_PROXY:'https://example.invalid/suspicious?x=1',NPM_TOKEN:'secret'});assert.equal(b.proxy,null);assert.deepEqual(b.workerEnv,{});
});
test('Node-only portable package offers official help and refuses a network install plan',async()=>{
 const root=temporary();try{
  const node=path.join(root,'tools','node');fs.mkdirSync(node,{recursive:true});fs.writeFileSync(path.join(node,'CLI-GRAPH-NODE-ONLY.txt'),'Node-only fixture');
  let fetches=0,workers=0;
  const setup=new ConsumerSetup(root,{catalog:missing,fetchFn:async()=>{fetches++;throw Error('NO_NETWORK');},preflight:check,workerFactory:()=>{workers++;}});
  setup.start();assert.equal(setup.snapshot().installation_mode,'official_help_only');
  await assert.rejects(()=>setup.prepare('codex'),/NPM11_RUNTIME_REQUIRED/);assert.equal(fetches,0);assert.equal(workers,0);
  assert.throws(()=>setup.begin('0'.repeat(64)),/NPM11_RUNTIME_REQUIRED/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
