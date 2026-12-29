import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {validateWindowsSessionIndex,windowsRuntimeFiles,windowsPackageFiles} from '../modules/windows-session-store.mjs';
const index=JSON.parse(fs.readFileSync(new URL('../modules/windows-session-index-v1.json',import.meta.url),'utf8'));
test('Windows fixed companion inventory rejects arbitrary DLL, duplicate ID and traversal',()=>{
 assert.doesNotThrow(()=>validateWindowsSessionIndex(index));
 for(const p of [structuredClone(index),structuredClone(index),structuredClone(index)]){assert.ok(p);}
 let p=structuredClone(index);p.companions[0].files[0].path='../untrusted.dll';assert.throws(()=>validateWindowsSessionIndex(p));
 p=structuredClone(index);p.companions[1].id=p.companions[0].id;assert.throws(()=>validateWindowsSessionIndex(p));
 p=structuredClone(index);p.builtin.entrypoint='other.dll';assert.throws(()=>validateWindowsSessionIndex(p));
 assert.deepEqual(windowsRuntimeFiles('kimi-code'),['GraphSession-kimi-code.deps.json','GraphSession-kimi-code.dll','GraphSession-kimi-code.runtimeconfig.json']);
 assert.ok(!windowsPackageFiles('kimi-code').includes('ZstdSharp.dll'));assert.deepEqual(windowsRuntimeFiles('minimax-code'),['GraphSession-minimax-code.deps.json','GraphSession-minimax-code.dll','GraphSession-minimax-code.runtimeconfig.json']);assert.ok(!windowsPackageFiles('minimax-code').includes('ZstdSharp.dll'));
});
