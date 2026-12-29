import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {downloadPlan} from '../modules/cli-download.mjs';import {assessPackage,validateInstallLock,installOfficialPackage,verifyInstalledPackage} from '../modules/cli-install.mjs';
const p=downloadPlan('dsh','0.4.0-rc.1'),hash='sha512-'+createHash('sha512').update('public fixture').digest('base64');
const semver={validRange:r=>r==='^24.22.3 || >=26.13.1'?r:null,satisfies:(v,r)=>v==='v24.24.0'};
const doc={engines:{node:'^24.22.3 || >=26.13.1'},bin:{dsh:'./lib/bin.js'}};
test('install preflight refuses incompatible Node, OS, architecture, unsafe bin and unknown libc',()=>{
 const opts={nodeVersion:'v24.24.0',platform:'linux',arch:'x64',semver};
 assert.equal(assessPackage(p,doc,opts).compatible,true);
 assert.equal(assessPackage(p,doc,{...opts,nodeVersion:'v22.0.0'}).compatible,false);
 assert.equal(assessPackage(p,{...doc,os:['!linux']},opts).compatible,false);
 assert.equal(assessPackage(p,{...doc,cpu:['arm64']},opts).compatible,false);
 assert.equal(assessPackage(p,{...doc,bin:{dsh:'../../x.js'}},opts).compatible,false);
 assert.equal(assessPackage(p,{...doc,libc:['glibc']},opts).compatible,false);
});
test('lock must contain exact downloaded root integrity and only npm registry dependency URLs',()=>{
 const top='node_modules/'+p.package;
 const lock={lockfileVersion:3,packages:{'':{dependencies:{[p.package]:'file:package.tgz'}},[top]:{version:p.version,resolved:'file:package.tgz',integrity:hash},'node_modules/test':{version:'1.0.0',resolved:'https://registry.npmjs.org/test/-/test-1.0.0.tgz',integrity:hash}}};
 assert.equal(validateInstallLock(lock,p,hash),2);
 for(const url of ['https://example.invalid/a.tgz','file:../../x','git+https://example.invalid/a','https://registry.npmjs.org.evil.invalid/test.tgz']){
  const x=structuredClone(lock);x.packages['node_modules/test'].resolved=url;assert.throws(()=>validateInstallLock(x,p,hash));
 }
 const y=structuredClone(lock);y.packages[top].integrity='sha512-'+createHash('sha512').update('different').digest('base64');assert.throws(()=>validateInstallLock(y,p,hash));
 const z=structuredClone(lock);z.packages['node_modules/../x']=z.packages['node_modules/test'];assert.throws(()=>validateInstallLock(z,p,hash));
});
test('install and vendor version execution are separately explicit opt-ins, no paths accessed without permission',async()=>{
 await assert.rejects(installOfficialPackage({id:p.id,version:p.version,root:'/nonexistent'}),/EXPLICIT_INSTALL_CONFIRMATION_REQUIRED/);
 assert.throws(()=>verifyInstalledPackage({id:p.id,version:p.version,root:'/nonexistent'}),/EXPLICIT_VERSION_EXECUTION_CONFIRMATION_REQUIRED/);
});
