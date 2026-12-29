import fs from 'node:fs';
import readline from 'node:readline';
import { P0SnapshotAdapter } from '../collector/p0-adapter.mjs';
import { ReplayGraph } from '../correlator/replay-graph.mjs';
const [file,host,boot,classification,...extra]=process.argv.slice(2);
if(!file||!host||!boot||!['real_os_snapshot','synthetic'].includes(classification)||extra.length){
  console.error('Usage: node protocol/replay.mjs <probe.ndjson> <host-id> <boot-id> <real_os_snapshot|synthetic>');
  process.exitCode=2;
}else{
  try{
    let adapter=null;
    const graph=new ReplayGraph();let input=0,events=0;
    for await(const line of readline.createInterface({input:fs.createReadStream(file,{encoding:'utf8'}),crlfDelay:Infinity})){
      if(!line.trim())continue;
      input++;let source;
      try{source=JSON.parse(line.replace(/^\uFEFF/,''));}catch{throw new Error('INVALID_NDJSON_LINE');}
      if(!adapter)adapter=new P0SnapshotAdapter({host_id:host,boot_id:boot,evidence_class:classification,source:source.source});
      for(const e of adapter.convert(source)){events++;graph.apply(e);}
    }
    graph.finishReplay();
    process.stdout.write(JSON.stringify({input_snapshots:input,protocol_events:events,streams:graph.snapshot()})+'\n');
  }catch{console.error('REPLAY_FAILED: input or protocol invalid');process.exitCode=1;}
}
