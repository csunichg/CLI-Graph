import {installPreflight,installOfficialPackage,verifyInstalledPackage} from '../modules/cli-install.mjs';
import {root} from '../collector/feed.mjs';
const [action,id,version,confirmation,...extra]=process.argv.slice(2);
try{
 if(!['preflight','install','verify'].includes(action)||action==='preflight'&&confirmation!==undefined||action!=='preflight'&&confirmation!=='--confirm')throw Error('USAGE: node scripts/cli-install.mjs preflight <id> <version> OR install|verify <id> <version> --confirm');
 let proxy=null,caFile=null;
 for(let i=0;i<extra.length;i++){
  if(action!=='install'||i+1>=extra.length)throw Error('INVALID_INSTALL_OPTION');
  if(extra[i]==='--proxy'&&proxy===null)proxy=extra[++i];
  else if(extra[i]==='--ca-file'&&caFile===null)caFile=extra[++i];
  else throw Error('INVALID_INSTALL_OPTION');
 }
 const result=action==='preflight'?await installPreflight({id,version,root}):action==='install'?await installOfficialPackage({id,version,root,confirmed:true,proxy,caFile}):verifyInstalledPackage({id,version,root,confirmed:true});
 console.log(JSON.stringify(result,null,2));
 if(action==='install')console.log('Isolated installation only. Lifecycle scripts disabled; the CLI has not been executed. An explicitly confirmed verify command checks --version in a clean local home.');
 if(action==='verify'&&result.status!=='version_verified_no_model')process.exitCode=2;
}catch(e){console.error('CLI_INSTALL_FAILED '+(e.code||e.message));process.exitCode=1;}
