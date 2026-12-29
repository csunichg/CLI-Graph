import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {compileDiscoveryRules,matchEnabledRules} from '../modules/discovery-rules.mjs';
const data=JSON.parse(fs.readFileSync(new URL('../modules/dlc/dsh/discovery-v1.json',import.meta.url)));
const dsh=compileDiscoveryRules('dsh',data);
test('official npm DSH launcher matches known Node script path only',()=>{assert.equal(dsh.match('C:\\Node24\\node.exe','C:\\Node24\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js',{windows:true}),true);assert.equal(dsh.match('/usr/bin/node','/opt/app/node_modules/@deepseek-ai/dsh/lib/bin.js'),true);assert.equal(dsh.match('/usr/bin/python','/opt/app/node_modules/@deepseek-ai/dsh/lib/bin.js'),false);assert.equal(dsh.match('/usr/bin/node','/opt/dsh-unrelated.js'),false);assert.equal(dsh.match('/usr/bin/node','/opt/app/node_modules/@deepseek-ai/dsh/lib/bin.js some prompt'),false);});
test('reject relative/traversal and fabricated lookalike selector',()=>{for(const p of ['node_modules/@deepseek-ai/dsh/lib/bin.js','/foo/../node_modules/@deepseek-ai/dsh/lib/bin.js','/foo/notnode_modules/@deepseek-ai/dsh/lib/bin.js','/foo/node_modules/@deepseek-ai/dsh/lib/bin.js.bak'])assert.equal(dsh.match('/usr/bin/node',p),false);});
test('DSH only becomes recognized when DLC rules explicitly enabled',()=>{const exe='/usr/bin/node',p='/opt/app/node_modules/@deepseek-ai/dsh/lib/bin.js';assert.equal(matchEnabledRules([],exe,p),null);assert.equal(matchEnabledRules([dsh],exe,p),'dsh');assert.equal(matchEnabledRules([dsh,dsh],exe,p),null);});
test('malformed or executable rule definitions rejected',()=>{assert.throws(()=>compileDiscoveryRules('dsh',{...data,command:'do something'}));assert.throws(()=>compileDiscoveryRules('dsh',{...data,script_processes:[{hosts:['node'],script_suffix:'node_modules/@deepseek-ai/dsh/../x.js'}]}));assert.throws(()=>compileDiscoveryRules('other',data));});
test('controlled real Linux Node process verifies script selector only (not actual DSH)',{skip:process.platform!=='linux'},async()=>{const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'graph-dsh-fixture-'));const p=path.join(tmp,'node_modules/@deepseek-ai/dsh/lib/bin.js');fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,'setTimeout(()=>{}, 30000);');const child=spawn(process.execPath,[p],{stdio:'ignore'});try{await new Promise(r=>setTimeout(r,150));const exe=fs.readlinkSync('/proc/'+child.pid+'/exe'),buf=fs.readFileSync('/proc/'+child.pid+'/cmdline'),fields=buf.toString().split('\0');assert.equal(matchEnabledRules([],exe,fields[1]),null);assert.equal(matchEnabledRules([dsh],exe,fields[1]),'dsh');}finally{child.kill();}});

