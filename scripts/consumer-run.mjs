// Invoked only by the person's deliberate local double-click; the web server
// and installer never start this interactive vendor CLI.
import {spawn} from 'node:child_process';
import {resolveInstalledPackage} from '../modules/cli-install.mjs';
import {root} from '../collector/feed.mjs';
const [id,version,...rest]=process.argv.slice(2);
try{
 if(rest.length)throw Error('INVALID_LAUNCH_ARGUMENTS');
 const {tc,bin}=resolveInstalledPackage({id,version,root});
 // User deliberately starts their CLI; preserve their normal terminal/account
 // environment. Do not supply prompts, tasks or automatic authentication.
 const child=spawn(tc.node,[bin],{stdio:'inherit',shell:false,windowsHide:false,cwd:process.cwd(),env:process.env});
 child.once('error',()=>{console.error('CLI 启动失败，请查看官方安装说明。');process.exitCode=1;});
 child.once('exit',code=>{process.exitCode=code??1;});
}catch{console.error('CLI 未通过本地完整性或运行环境检查，请回到图谱查看官方安装帮助。');process.exitCode=1;}
