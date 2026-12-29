import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
if(process.platform!=='win32')throw Error('Windows only');
const child=spawn(process.execPath,['graph/windows-core-server.mjs','--tray-control'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
try{
 const closed=once(child,'close');
 const url=await new Promise((resolve,reject)=>{let text='';child.stdout.on('data',b=>{text+=b;const m=text.match(/GRAPH_READY (http[^\n]+)/);if(m)resolve(new URL(m[1]));});child.once('error',reject);child.once('exit',()=>reject(Error('Graph exited unexpectedly')));});
 assert.equal((await fetch(url.origin+'/api/monitor/state',{headers:{'X-Graph-Token':url.hash.slice(1)}})).status,200);
 child.stdin.end();const [code]=await closed;assert.equal(code,0);
 await assert.rejects(fetch(url.origin+'/api/monitor/state',{headers:{'X-Graph-Token':url.hash.slice(1)}}));
 console.log('TRAY_PARENT_PIPE_EOF_STOP_OK');
}finally{if(child.exitCode===null){child.stdin.end();await once(child,'close');}}
