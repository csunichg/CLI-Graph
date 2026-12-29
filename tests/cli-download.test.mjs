import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';
import {downloadPlan,downloadOfficialPackage} from '../modules/cli-download.mjs';
const b=Buffer.from('public archive fixture, never execute'),integrity='sha512-'+createHash('sha512').update(b).digest('base64');
const p=downloadPlan('codex','1.2.3');
const meta={name:p.package,version:p.version,dist:{tarball:'https://registry.npmjs.org'+p.tarball_path,integrity}};
test('fixed package identities, exact versions, and no arbitrary commands',()=>{
 assert.equal(p.package,'@openai/codex');assert.throws(()=>downloadPlan('x','1.2.3'));assert.throws(()=>downloadPlan('codex','latest'));assert.throws(()=>downloadPlan('codex','1.2.3;touch x'));
});
test('explicit download preserves verified archive only, refuses unsafe URL/hash/overwrite',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cli-download-'));
 let calls=0;const fetchFn=async(url,opts)=>{calls++;assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');return url===p.metadata_url?new Response(JSON.stringify(meta)):new Response(b);};
 const args={id:p.id,version:p.version,root,fetchFn};
 try{
  await assert.rejects(downloadOfficialPackage(args),/CONFIRMATION/);assert.equal(calls,0);
  await assert.rejects(downloadOfficialPackage({...args,confirmed:true,fetchFn:async()=>new Response(JSON.stringify({...meta,dist:{...meta.dist,tarball:'https://example.com/x'}}))}),/UNTRUSTED/);
  await assert.rejects(downloadOfficialPackage({...args,confirmed:true,fetchFn:async(url)=>url===p.metadata_url?new Response(JSON.stringify(meta)):new Response('bad')}),/INTEGRITY/);
  const output=path.join(root,'data','downloads');assert.deepEqual(fs.readdirSync(output),[]);
  const r=await downloadOfficialPackage({...args,confirmed:true});assert.equal(r.status,'downloaded_integrity_checked_not_installed');assert.deepEqual(fs.readFileSync(path.join(output,p.filename)),b);assert.equal(fs.statSync(path.join(output,p.filename)).nlink,1);
  await assert.rejects(downloadOfficialPackage({...args,confirmed:true}),/ALREADY_EXISTS/);assert.deepEqual(fs.readdirSync(output),[p.filename]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
