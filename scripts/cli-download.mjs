import {downloadPlan,downloadOfficialPackage} from '../modules/cli-download.mjs';
import {root} from '../collector/feed.mjs';
const [action,id,version,confirmation,...extra]=process.argv.slice(2);
try{
 if(extra.length||!['plan','download'].includes(action)||action==='plan'&&confirmation!==undefined||action==='download'&&confirmation!=='--confirm')throw Error('USAGE: node scripts/cli-download.mjs plan <id> <exact-version> OR download <id> <exact-version> --confirm');
 const result=action==='plan'?downloadPlan(id,version):await downloadOfficialPackage({id,version,root,confirmed:true});
 console.log(JSON.stringify(result,null,2));
 if(action==='download')console.log('Saved in data/downloads. Archive only; not installed or executed. Verify official runtime requirements before installation.');
}catch(e){console.error('CLI_DOWNLOAD_FAILED '+(e.code||e.message));process.exitCode=1;}
