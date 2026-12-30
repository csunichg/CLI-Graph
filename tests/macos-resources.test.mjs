import test from 'node:test';
import assert from 'node:assert/strict';
import {ResourceWindow} from '../collector/macos/resources.mjs';
const MiB=1024**2;
const sample={memory:1,thermal:0,cpu:20,swap:3000*MiB,ram:16000*MiB,out:0,processes:[[11,10*MiB,121.24],[42,30,0]]};
const targets=new Set([11]);
test('only observed targets included, no prompt identifiers or double counting',()=>{
 const w=new ResourceWindow();
 w.add({...sample,processes:[...sample.processes,...sample.processes]},targets,1000);
 const r=w.snapshot(1100);
 assert.deepEqual(r.processes,[{pid:11,rss:10*MiB,cpu:121.2}]);
 assert.equal(r.rss,10*MiB);
 assert.equal(r.level,'normal');
 assert.doesNotMatch(r.prompt,/11|42|PID|\/Users/);
 assert.equal(w.snapshot(5000),null);
 w.reset();assert.equal(w.snapshot(),null);
});
test('CPU advice requires a sustained average and resets after a sampling gap',()=>{
 const w=new ResourceWindow();
 for(let i=0;i<9;i++)w.add({...sample,cpu:99},targets,i*1000);
 assert.equal(w.snapshot(8000).level,'normal');
 w.add(sample,targets,9000);
 assert.equal(w.snapshot(9000).level,'high');assert.match(w.latest.prompt,/串行/);
 w.add(sample,targets,20000);
 assert.equal(w.latest.level,'normal');assert.equal(w.latest.trend.length,1);
});
test('pressure, swap churn and heat guide independent actions',()=>{
 const w=new ResourceWindow();
 for(let i=0;i<41;i++)w.add({...sample,out:9*MiB*i},targets,i*1000);
 assert.equal(w.latest.swapped,270*MiB);
 assert.equal(w.latest.trend.length,31);
 assert.equal(w.latest.level,'high');assert.match(w.latest.prompt,/日志/);
 w.add({...sample,memory:2,thermal:3},targets,41000);
 assert.equal(w.latest.level,'critical');
 assert.match(w.latest.prompt,/确认/);assert.match(w.latest.prompt,/日志/);
 assert.equal(w.latest.swapped,null);
 w.add({...sample,memory:4},targets,42000);
 assert.equal(w.latest.level,'critical');
});
test('unavailable samples are never treated as zero pressure',()=>{
 const w=new ResourceWindow();
 w.add({processes:[],memory:0,thermal:-1,cpu:-1,swap:-1,out:-1},targets);
 assert.equal(w.latest.level,'partial');
 for(const key of ['cpu','swap','memory','thermal','rss','swapped'])assert.equal(w.latest[key],null);
 w.add(null,targets);assert.equal(w.snapshot(),null);
});
