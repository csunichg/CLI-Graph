import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {compileDiscoveryRules,matchEnabledRules} from '../modules/discovery-rules.mjs';
const data=JSON.parse(fs.readFileSync(new URL('../modules/dlc/dsh/discovery-v1.json',import.meta.url),'utf8'));
const rule=compileDiscoveryRules('dsh',data);
const dir=path.resolve('build/dsh-official-fixture'),entry=path.join(dir,'node_modules/@deepseek-ai/dsh/lib/bin.js'),home=path.join(dir,'test-home');
assert.ok(fs.existsSync(entry),'install official isolated fixture first');
const child=spawn(process.execPath,[entry,'--version'],{cwd:dir,env:{HOME:home,DSH_HOME:home,PATH:path.dirname(process.execPath)+':/usr/bin:/bin',LANG:'C.UTF-8'},stdio:['ignore','pipe','pipe']});
let output='',err='';
child.stdout.on('data',x=>output+=x);child.stderr.on('data',x=>err+=x);
const exited=once(child,'close');let observed=false,pid=child.pid;
for(let i=0;i<150&&!observed;i++){
 try{const exe=fs.readlinkSync('/proc/'+pid+'/exe'),args=fs.readFileSync('/proc/'+pid+'/cmdline').toString().split('\0');
  if(matchEnabledRules([rule],exe,args[1])==='dsh'){assert.equal(matchEnabledRules([],exe,args[1]),null);observed=true;}
 }catch{}
 if(!observed)await new Promise(r=>setTimeout(r,5));
}
const [code]=await exited;assert.equal(code,0,err);assert.match(output.trim(),/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/);assert.ok(observed,'official launcher not identified while running');
console.log(JSON.stringify({source:'official npm DSH isolated fixture',version:output.trim(),pid,observed:true,disabledNotDetected:true,exitCode:code,modelCalls:0}));

