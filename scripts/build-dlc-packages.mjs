import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {validateManifest} from '../modules/registry.mjs';
import {compileDiscoveryRules} from '../modules/discovery-rules.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.join(root,'dist','dlc');
fs.mkdirSync(dir,{recursive:true});
const release=[];
for(const [id,name] of [['dsh','DSH CLI'],['kimi-code','Kimi Code'],['minimax-code','MiniMax Code']]){
 const manifest=validateManifest({schema_version:1,id,display_name:name,version:'0.1.0',protocol_version:1,core_compat:{major:0,min_minor:1},platforms:['linux-x64'],capabilities:['process_discovery'],entrypoint:'bin/discovery-v1.json',license:'MIT'});
 const discovery=JSON.parse(fs.readFileSync(path.join(root,'modules','dlc',id,'discovery-v1.json'),'utf8'));compileDiscoveryRules(id,discovery);
 const bytes=Buffer.from(JSON.stringify({schema_version:1,format:'cli-graph-declarative-dlc-v1',manifest,discovery},null,2)+'\n','utf8');
 const filename=id+'-'+manifest.version+'.dlc.json';fs.writeFileSync(path.join(dir,filename),bytes);
 release.push({id,version:manifest.version,filename,sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length,platforms:manifest.platforms});
}
const index={schema_version:1,channel:'local-preview-pinned',packages:release};
fs.writeFileSync(path.join(root,'modules','release-index-v1.json'),JSON.stringify(index,null,2)+'\n');
console.log(JSON.stringify({built:release.length,channel:index.channel,packages:release.map(x=>x.filename)}));

