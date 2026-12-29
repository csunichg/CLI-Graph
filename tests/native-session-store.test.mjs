import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';
import {NativeSessionStore,validateNativeSessionIndex} from '../modules/native-session-store.mjs';
import {Feed} from '../collector/feed.mjs';
const linux=process.platform==='linux'&&process.arch==='x64';
const hash=b=>createHash('sha256').update(b).digest('hex');
const entry=(p,b)=>({path:p,size:b.length,sha256:hash(b)});
const fakeElf=()=>{const b=Buffer.alloc(256,3);b.set([0x7f,0x45,0x4c,0x46,2,1,1]);b.writeUInt16LE(3,16);b.writeUInt16LE(62,18);return b;};
function setup(t){
 const temp=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'native-session-store-test-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const root=path.join(temp,'core'),pkg=path.join(temp,'pkg');fs.mkdirSync(root);fs.mkdirSync(pkg);const binary=fakeElf();
 const parts=new Map([['bin/dsh-linux-session-adapter',binary],['libraries/AgentSpeed-MIT.txt',Buffer.from('test fixture notice')],['THIRD_PARTY_NOTICES.md',Buffer.from('fixture')],['manifest.json',Buffer.from('{}')],['README.txt',Buffer.from('fixture')],['SHA256SUMS.txt',Buffer.from('fixture')]]);
 for(const [p,b] of parts){const f=path.join(pkg,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,b);}
 const cb=fakeElf();fs.mkdirSync(path.join(root,'build'));fs.writeFileSync(path.join(root,'build','codex-linux-session-adapter'),cb,{mode:0o700});
 const index={schema_version:1,channel:'private-native-session-preview-pinned',platform:'linux-x64',codex_builtin:{entrypoint:'build/codex-linux-session-adapter',size:cb.length,sha256:hash(cb)},companions:[{id:'dsh',version:'0.2.0-dev',entrypoint:'bin/dsh-linux-session-adapter',files:[...parts].map(([p,b])=>entry(p,b))}]};
 return {root,pkg,index,parts,binary};
}
test('native companion pinned manifest rejects traversal/duplicate entries',t=>{
 const {index}=setup(t);assert.doesNotThrow(()=>validateNativeSessionIndex(index));const bad=structuredClone(index);bad.companions[0].files[0].path='../secret';assert.throws(()=>validateNativeSessionIndex(bad));assert.throws(()=>validateNativeSessionIndex({...index,platform:'win32-x64'}));assert.throws(()=>validateNativeSessionIndex({...index,codex_builtin:{...index.codex_builtin,entrypoint:'evil'}}));
});
test('local companion installs disabled, revalidates exact bytes, uninstall removes only known file',{skip:!linux},t=>{
 const {root,pkg,index,binary}=setup(t);const s=new NativeSessionStore(root,{index});
 assert.equal(s.status('dsh').state,'not_installed');assert.equal(s.verifyBuiltin(),path.join(root,'build','codex-linux-session-adapter'));
 assert.equal(s.install('dsh',pkg).status,'installed_disabled');assert.equal(s.install('dsh',pkg).status,'already_installed');
 const file=s.verifyInstalled('dsh');assert.deepEqual(fs.readFileSync(file),binary);assert.equal(fs.statSync(file).mode&0o777,0o500);
 const other=path.join(root,'data','other.txt');fs.writeFileSync(other,'keep');
 fs.chmodSync(file,0o700);const changed=Buffer.from(binary);changed[40]^=1;fs.writeFileSync(file,changed);fs.chmodSync(file,0o500);
 assert.equal(s.status('dsh').state,'corrupt_or_unsafe');assert.throws(()=>s.verifyInstalled('dsh'),/DIGEST_MISMATCH/);assert.equal(s.uninstall('dsh'),true);assert.equal(fs.readFileSync(other,'utf8'),'keep');
});
test('tampered package, extra file, missing file and symlink rejected before store write',{skip:!linux},t=>{
 const {root,pkg,index,parts}=setup(t),s=new NativeSessionStore(root,{index});
 const f=path.join(pkg,'manifest.json');fs.writeFileSync(f,'XX');assert.throws(()=>s.install('dsh',pkg),/DIGEST_MISMATCH/);assert.ok(!fs.existsSync(path.join(root,'data')));
 fs.writeFileSync(f,parts.get('manifest.json'));const extra=path.join(pkg,'install.sh');fs.writeFileSync(extra,'malicious');assert.throws(()=>s.install('dsh',pkg),/UNEXPECTED/);fs.unlinkSync(extra);
 fs.unlinkSync(f);assert.throws(()=>s.install('dsh',pkg),/MISSING/);const real=path.join(root,'fixture.json');fs.writeFileSync(real,parts.get('manifest.json'));fs.symlinkSync(real,f);assert.throws(()=>s.install('dsh',pkg),/UNSAFE/);assert.ok(!fs.existsSync(path.join(root,'data')));
});
test('unsupported platform status incompatible; no binary install',{skip:!linux},t=>{const {root,pkg,index}=setup(t);const s=new NativeSessionStore(root,{index,platform:'win32-x64'});assert.equal(s.status('dsh').state,'incompatible_platform');assert.throws(()=>s.install('dsh',pkg),/INCOMPATIBLE_PLATFORM/);});
test('per-launch verifier fails closed before spawn; sibling code is not invoked',()=>{let lost=0,seen=0;const f=new Feed({exe:process.execPath,args:['-e','console.log("should not run")'],env:{},dll:null,onMessage:()=>seen++,onLost:()=>lost++,beforeLaunch:()=>{throw Error('digest mismatch');}});f.start();assert.equal(f.child,null);assert.equal(f.running,false);assert.equal(f.errors,1);assert.equal(seen,0);assert.equal(lost,1);f.stop();});
test('native companion index accepts only known exact distinct vendor paths',t=>{
 const {index}=setup(t);const kimi=structuredClone(index.companions[0]);kimi.id='kimi-code';kimi.entrypoint='bin/kimi-code-linux-session-adapter';kimi.files[0].path=kimi.entrypoint;
 const good={...index,companions:[...index.companions,kimi]};assert.doesNotThrow(()=>validateNativeSessionIndex(good));
 assert.throws(()=>validateNativeSessionIndex({...index,companions:[...index.companions,index.companions[0]]}));
 assert.throws(()=>validateNativeSessionIndex({...index,companions:[...index.companions,{...kimi,id:'arbitrary'}]}));
 assert.throws(()=>validateNativeSessionIndex({...index,companions:[...index.companions,{...kimi,entrypoint:'bin/dsh-linux-session-adapter'}]}));
});
test('MiniMax native companion exact entrypoint and known vendor identity',t=>{
 const {index}=setup(t),mini=structuredClone(index.companions[0]);mini.id='minimax-code';mini.entrypoint='bin/minimax-code-linux-session-adapter';mini.files[0].path=mini.entrypoint;
 assert.doesNotThrow(()=>validateNativeSessionIndex({...index,companions:[...index.companions,mini]}));
 assert.throws(()=>validateNativeSessionIndex({...index,companions:[...index.companions,{...mini,entrypoint:'bin/codex-linux-session-adapter'}]}));
});
