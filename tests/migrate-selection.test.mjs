import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {ConsumerPreferences} from '../modules/consumer-preferences.mjs';
import {migrateSelection} from '../scripts/migrate-selection.mjs';
function fixture(t){
 const base=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'graph-migrate-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true,maxRetries:3,retryDelay:100}));
 const add=name=>{const root=path.join(base,name);for(const rel of ['graph/core-server.mjs','modules/consumer-preferences.mjs','ui/index.html']){const f=path.join(root,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'fixture');}return root;};
 const from=add('old'),to=add('new');return {base,from,to};
}
test('migration preview is read-only; application copies only verified selection and preserves old root', t=>{
 const {from,to}=fixture(t);const source=new ConsumerPreferences(from);source.save(['dsh','kimi-code']);
 const old=path.join(from,'data');for(const filename of ['credential-fixture.txt','history-fixture.json','session-consent-fixture.json','aliases-fixture.json'])fs.writeFileSync(path.join(old,filename),'SYNTHETIC-SECRET',{mode:0o600});
 const args={from,to};
 assert.deepEqual(migrateSelection(args),{state:'ready_to_import',selected:['dsh','kimi-code'],monitoring:'paused_on_relaunch',changed:false});
 assert.equal(fs.existsSync(path.join(to,'data')),false);
 assert.equal(migrateSelection({...args,apply:true}).state,'imported_selection_only');
 assert.deepEqual(new ConsumerPreferences(to).read(),['dsh','kimi-code']);
 assert.deepEqual(fs.readdirSync(path.join(to,'data')),['consumer-preferences']);
 assert.deepEqual(source.read(),['dsh','kimi-code']);assert.equal(fs.readFileSync(path.join(old,'credential-fixture.txt'),'utf8'),'SYNTHETIC-SECRET');
 assert.equal(migrateSelection({...args,apply:true}).state,'destination_selection_exists');
 assert.deepEqual(new ConsumerPreferences(to).read(),['dsh','kimi-code']);
});
test('existing empty choice is still an existing choice and may not be overwritten',t=>{
 const {from,to}=fixture(t);new ConsumerPreferences(from).save(['codex']);const p=new ConsumerPreferences(to);p.save([]);
 assert.throws(()=>p.save(['codex'],{onlyIfAbsent:true}),/PREFERENCES_ALREADY_EXIST/);
 assert.equal(migrateSelection({from,to,apply:true}).state,'destination_selection_exists');assert.deepEqual(p.read(),[]);
});
test('absent, malformed, linked, unrelated and nested source data fail closed',t=>{
 const {base,from,to}=fixture(t);
 assert.equal(migrateSelection({from,to,apply:true}).state,'no_previous_selection');assert.equal(fs.existsSync(path.join(to,'data')),false);
 assert.throws(()=>migrateSelection({from:base,to,apply:true}),/PACKAGE_ROOT_NOT_RECOGNIZED/);
 assert.throws(()=>migrateSelection({from,to:from,apply:true}),/DISTINCT_PACKAGE_ROOTS_REQUIRED/);
 const p=new ConsumerPreferences(from);p.save(['codex']);const f=path.join(from,'data','consumer-preferences','selection.json');fs.writeFileSync(f,'{"version":1,"completed":true,"selected":["codex"],"api_key":"synthetic"}');
 assert.throws(()=>migrateSelection({from,to,apply:true}),/INVALID_GUIDE_PREFERENCES/);assert.equal(fs.existsSync(path.join(to,'data')),false);
 fs.unlinkSync(f);const linked=path.join(base,'outside');fs.writeFileSync(linked,'SYNTHETIC',{mode:0o600});fs.linkSync(linked,f);
 assert.throws(()=>migrateSelection({from,to,apply:true}),/UNSAFE_GUIDE_PREFERENCES/);assert.equal(fs.readFileSync(linked,'utf8'),'SYNTHETIC');assert.equal(fs.existsSync(path.join(to,'data')),false);
});
