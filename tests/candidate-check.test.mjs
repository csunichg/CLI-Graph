import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {reviewCandidate} from '../modules/candidate-check.mjs';
const root=new URL('../examples/extensions/',import.meta.url),pkg=JSON.parse(fs.readFileSync(new URL('example-process.dlc.json',root))),fixture=JSON.parse(fs.readFileSync(new URL('example-process-fixtures.json',root)));
const buf=x=>Buffer.from(JSON.stringify(x)),check=(p,f,known=[])=>reviewCandidate(buf(p),buf(f),{knownDiscovery:known});
test('fictional authoring candidate can pass all platform fixtures but never receives installation authority',()=>{
 const v=check(pkg,fixture);assert.equal(v.review_result,'authoring_checks_passed');assert.equal(v.failed_cases,0);assert.equal(v.uncovered_requirements,0);assert.equal(v.install_authorized,false);assert.equal(v.execution_authorized,false);assert.equal(v.network_used,false);assert.match(v.sha256,/^[a-f0-9]{64}$/);
});
test('bad capability, unsupported platform, incompatible core, arbitrary entrypoint and credential-like extra fields are rejected',()=>{
 for(const mutate of [p=>p.manifest.capabilities.push('semantic_delegation'),p=>p.manifest.platforms.push('linux-arm64'),p=>p.manifest.core_compat.min_minor=99,p=>p.manifest.entrypoint='bin/worker.exe',p=>p.install_command='not allowed',p=>p.manifest.id='codex']){
  const p=structuredClone(pkg);mutate(p);assert.throws(()=>check(p,fixture));
 }
 assert.throws(()=>reviewCandidate(Buffer.alloc(65537),buf(fixture)),/SIZE_LIMIT/);
 assert.throws(()=>reviewCandidate(Buffer.from([0xff]),buf(fixture)),/INVALID_JSON/);
});
test('missing negative or positive platform coverage and collision fail; real paths refused',()=>{
 const f=structuredClone(fixture);f.cases=f.cases.filter(c=>c.platform!=='win32-x64'||!c.expected);assert.equal(check(pkg,f).review_result,'needs_revision');
 const wrong=structuredClone(fixture);wrong.cases[0].expected=false;assert.ok(check(pkg,wrong).failed_cases>0);
 const external=structuredClone(fixture);external.cases[0].script_selector='/home/person/private';assert.throws(()=>check(pkg,external),/SYNTHETIC_PATHS_ONLY/);
 const other={...pkg.discovery,module_id:'other-tool'};const result=check(pkg,fixture,[other]);assert.equal(result.review_result,'needs_revision');assert.equal(result.collisions.length,2);
 const different={...pkg.discovery,module_id:'other-tool',script_processes:[{hosts:['bun'],script_suffix:pkg.discovery.script_processes[0].script_suffix}]};assert.equal(check(pkg,fixture,[different]).review_result,'authoring_checks_passed');
});
