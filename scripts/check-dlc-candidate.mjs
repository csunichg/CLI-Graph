// Explicit authoring-only check. No registry writes, package install, process
// discovery, model invocation, account read, or outbound network.
import fs from 'node:fs';
import {reviewCandidate} from '../modules/candidate-check.mjs';
const known=['../modules/builtin/codex/discovery-v1.json','../modules/dlc/dsh/discovery-v1.json','../modules/dlc/kimi-code/discovery-v1.json','../modules/dlc/minimax-code/discovery-v1.json'];
function read(file){const prior=fs.lstatSync(file);if(!prior.isFile()||prior.isSymbolicLink()||prior.size>65536)throw Error('CANDIDATE_SIZE_LIMIT');const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));try{const current=fs.fstatSync(fd);if(!current.isFile()||current.ino!==prior.ino||current.dev!==prior.dev||current.size>65536)throw Error('CANDIDATE_SIZE_LIMIT');const bytes=Buffer.alloc(65537),n=fs.readSync(fd,bytes,0,bytes.length,0);if(n>65536||n!==current.size||fs.fstatSync(fd).size!==current.size)throw Error('CANDIDATE_SIZE_LIMIT');return bytes.subarray(0,n);}finally{fs.closeSync(fd);}}
try{
 if(process.argv.length!==4)throw Error('USAGE_check-dlc-candidate_PACKAGE_FIXTURES');
 const result=reviewCandidate(read(process.argv[2]),read(process.argv[3]),{knownDiscovery:known.map(p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8')))});
 console.log(JSON.stringify(result,null,2));if(result.review_result!=='authoring_checks_passed')process.exitCode=1;
}catch(e){const id=typeof e?.message==='string'&&/^[A-Za-z0-9_-]+$/.test(e.message)?e.message:'CANDIDATE_CHECK_FAILED';console.error(JSON.stringify({error:id,install_authorized:false,execution_authorized:false}));process.exitCode=1;}
