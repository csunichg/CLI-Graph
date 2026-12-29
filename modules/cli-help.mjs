// Official reference-only CLI help, verified 2026-12-28. No download,
// command execution, package installation, credential lookup, or PATH edit.
import fs from 'node:fs';
import path from 'node:path';
const entries=Object.freeze([
 Object.freeze({id:'codex',name:'Codex CLI',command:'codex',package:'@openai/codex',url:'https://github.com/openai/codex#quickstart',release_url:'https://github.com/openai/codex/releases/latest',verify:'codex --version',note:'优先从官方发行页选择系统对应的版本；使用 npm 安装时检查该版本的 Node 要求。'}),
 Object.freeze({id:'dsh',name:'DSH CLI',command:'dsh',package:'@deepseek-ai/dsh',url:'https://github.com/deepseek-ai/deepseek-harness',release_url:'https://www.deepseek.com/en/harness/',verify:'dsh --version',tested:'0.4.0-rc.1',note:'已测试 0.4.0-rc.1 的 npm 入口。此版本要求 Node 24.22.3 及以上的 24 系列，或 Node 26.13.1 及以上；按实际安装版本说明选择独立运行环境。'}),
 Object.freeze({id:'kimi-code',name:'Kimi Code',command:'kimi',package:'@moonshot-ai/kimi-code',url:'https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html',release_url:'https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html',verify:'kimi --version',note:'官方提供独立安装脚本和 npm 方式。不要覆盖已有不同版本的 Kimi 启动器。'}),
 Object.freeze({id:'minimax-code',name:'MiniMax Code',command:'mcode',package:'@minimax-ai/code',url:'https://github.com/MiniMax-AI/minimax-code/blob/main/docs/installation.md',release_url:'https://github.com/MiniMax-AI/minimax-code#quick-start',verify:'mcode --version',tested:'0.9.2',note:'使用官方安装帮助检查 Node 与 SQLite 原生模块兼容性。遇到版本不匹配时优先为 MiniMax 使用独立兼容运行时，不改变其他 CLI。'})
]);
const absolutePaths=(value,platform)=>String(value||'').split(platform==='win32'?';':':').filter(s=>s&&!s.includes('\0')&&(platform==='win32'?path.win32.isAbsolute(s):path.posix.isAbsolute(s))).slice(0,256);
function launcherFound(entry,{platform,pathValue,isFile}){
 const sep=platform==='win32'?path.win32:path.posix;
 const names=platform==='win32'?[entry.command+'.exe',entry.command+'.cmd',entry.command+'.bat',entry.command+'.ps1']:[entry.command];
 for(const dir of absolutePaths(pathValue,platform))for(const name of names){
  try{if(isFile(sep.join(dir,name),platform))return true;}catch{}
 }
 return false;
}
const defaultFile=(file,platform)=>{
 const s=fs.statSync(file);
 if(!s.isFile())return false;
 if(platform!=='win32')fs.accessSync(file,fs.constants.X_OK);
 return true;
};
export function readOnlyCliCatalog({platform=process.platform,pathValue=process.env.PATH,graphNode=process.version,isFile=defaultFile}={}){
 return {source:'fixed_official_reference_catalog',verified_date:'2026-12-28',platform:['linux','win32','darwin'].includes(platform)?platform:'other',
  graph_node:/^v\d+\.\d+\.\d+$/.test(graphNode)?graphNode:null,
  installation_execution:'manual_confirmation_required',
  clis:entries.map(e=>({...e,launcher_status:launcherFound(e,{platform,pathValue,isFile})?'launcher_found_version_unverified':'launcher_not_found_on_path'}))};
}

