import test from 'node:test';
import assert from 'node:assert/strict';
import {assessReleases,checkRelease} from '../modules/release-check.mjs';
import {startGraphServer} from '../graph/local-http.mjs';
const linux={platform:'linux',arch:'x64'},win={platform:'win32',arch:'x64'};
const release=(tag,{platform='Linux',draft=false,pre=tag.endsWith('-preview'),state='uploaded',size=42}={})=>({tag_name:tag,draft,prerelease:pre,html_url:'https://evil.invalid/not-used',assets:[{name:'CLI-Graph-'+platform+'-x64-'+tag+(platform==='Linux'?'.tar.gz':'.zip'),state,size,browser_download_url:'https://evil.invalid/not-used'}]});
test('checks versions and channels numerically, confirms known platform archive only',()=>{
 const rows=[release('v0.9.0-preview'),release('v0.10.0-preview'),release('v1.0.0',{draft:true}),release('v9.0.0',{platform:'Windows'}),release('v8.0.0-preview',{pre:false}),release('v100.0.0',{state:'new'}),release('v0.10.0')];
 assert.deepEqual(assessReleases('v0.6.0-preview',rows,linux),{state:'available',current:'v0.6.0-preview',latest:'v0.10.0'});
 assert.equal(assessReleases('v0.6.0-preview',rows,win).latest,'v9.0.0');
 assert.equal(assessReleases('v0.10.0',[release('v1.0.0-preview')],linux).state,'none_found');
 assert.equal(assessReleases('v0.10.0-preview',[release('v0.10.0')],linux).state,'available');
 assert.equal(assessReleases('v0.10.0',[release('v0.10.0-preview')],linux).state,'none_found');
 assert.equal(assessReleases('v0.6.0-preview',[release('v0.06.1-preview'),release('v0.7.0-preview',{size:0})],linux).latest,null);
});
test('unmarked builds and unsupported systems do not fetch; explicit check uses only fixed public endpoint',async()=>{
 let calls=0;
 const fetchFn=async(url,opts)=>{calls++;assert.equal(url,'https://api.github.com/repos/csunichg/CLI-Graph/releases?per_page=30');assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.deepEqual(Object.keys(opts.headers).sort(),['Accept','User-Agent']);return new Response(JSON.stringify([release('v0.7.0-preview')]));};
 assert.equal((await checkRelease(null,{...linux,fetchFn})).state,'unknown_build');
 assert.equal((await checkRelease('v0.6.0-preview',{platform:'darwin',arch:'arm64',fetchFn})).state,'unsupported_platform');
 assert.equal(calls,0);
 assert.deepEqual(await checkRelease('v0.6.0-preview',{...linux,fetchFn}),{state:'available',current:'v0.6.0-preview',latest:'v0.7.0-preview'});
 assert.equal(calls,1);
});
test('network, oversized, malformed and rate-limited responses cannot be reported as no update',async()=>{
 for(const fetchFn of [async()=>{throw Error('secret');},async()=>new Response('rate limit',{status:429}),async()=>new Response('{'),async()=>new Response('x'.repeat(2*1024*1024+1)),async()=>new Response(JSON.stringify(Array.from({length:31},()=>release('v0.6.0-preview'))))]){
  assert.deepEqual(await checkRelease('v0.6.0-preview',{...linux,fetchFn}),{state:'unavailable',current:'v0.6.0-preview',latest:null});
 }
});
test('local check requires POST, same origin, graph token, empty body, no automatic calls',async t=>{
 let count=0,resolve;
 const app=await startGraphServer({start(){},stop(){},snapshot(){return {mode:'fake'};}},{releaseChecker:async()=>{count++;return new Promise(r=>resolve=r);}});t.after(()=>app.stop());
 const url=app.origin+'/api/release/check',h={Origin:app.origin,'X-Graph-Token':app.token};
 await fetch(app.url);await fetch(app.origin+'/api/graph',{headers:h});assert.equal(count,0);
 assert.equal((await fetch(url,{headers:h})).status,404);
 assert.equal((await fetch(url,{method:'POST',headers:{'X-Graph-Token':app.token}})).status,403);
 assert.equal((await fetch(url,{method:'POST',headers:{Origin:'http://evil.invalid','X-Graph-Token':app.token}})).status,403);
 assert.equal((await fetch(url,{method:'POST',headers:{Origin:app.origin,'X-Graph-Token':'0'.repeat(64)}})).status,403);
 assert.equal((await fetch(url,{method:'POST',headers:h,body:'bad'})).status,400);assert.equal(count,0);
 const request=fetch(url,{method:'POST',headers:h});for(let i=0;i<100&&!resolve;i++)await new Promise(r=>setTimeout(r,10));assert.equal(count,1);
 assert.equal((await fetch(url,{method:'POST',headers:h})).status,409);
 resolve({state:'unknown_build',current:null,latest:null});
 assert.deepEqual(await (await request).json(),{state:'unknown_build',current:null,latest:null});assert.equal(count,1);
});
