// CI-only check: ordinary source builds must refuse release exports; a
// release-pinned candidate must generate and authenticate all exact assets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {validateRemoteRelease} from '../modules/remote-process-dlc.mjs';
import {exportProcessDlcAssets} from './export-process-dlc-assets.mjs';
import {exportNativeSessionAssets} from './export-native-session-assets.mjs';

const [coreArg,outputArg,platform,...extra]=process.argv.slice(2);
assert.ok(coreArg&&outputArg&&['linux-x64','win32-x64'].includes(platform)&&!extra.length);
const core=path.resolve(coreArg),output=path.resolve(outputArg);
const tag=validateRemoteRelease(JSON.parse(fs.readFileSync(path.join(core,'modules','remote-process-release-v1.json'),'utf8')));
const plans=[['process-assets','PROCESS',exportProcessDlcAssets],['session-assets','SESSION',exportNativeSessionAssets]];
for(const [name,kind,exportAssets] of plans){
 const dir=path.join(output,name);
 assert.ok(!fs.existsSync(dir),'fresh output required');
 if(tag===null){
  assert.throws(()=>exportAssets(core,dir,platform),/REMOTE_DLC_RELEASE_NOT_PINNED/);
  assert.ok(!fs.existsSync(dir));
  continue;
 }
 const result=exportAssets(core,dir,platform);assert.equal(result.release_tag,tag);assert.equal(result.published,false);assert.equal(result.assets.length,3);
 const manifest=fs.readFileSync(path.join(dir,kind+'-DLC-SHA256SUMS-'+platform+'.txt'),'utf8').trimEnd().split('\n');
 assert.equal(manifest.length,3);
 for(const a of result.assets){
  const bytes=fs.readFileSync(path.join(dir,a.name));assert.equal(bytes.length,a.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),a.sha256);assert.ok(manifest.includes(a.sha256+'  '+a.name));
 }
}
console.log(JSON.stringify({platform,release_tag:tag,export_verified:tag!==null,unpinned_export_refused:tag===null,published:false}));
