// Generate an inert, manually launched local shortcut after an isolated install.
// No external program is started. The only entry arguments are fixed catalog
// IDs and validated package versions.
import fs from 'node:fs';
import path from 'node:path';
import {downloadPlan} from './cli-download.mjs';
export function createConsumerLauncher(root,id,version){
 downloadPlan(id,version);
 const target=path.join(path.resolve(root),'data','cli-runtime',id,version),real=fs.realpathSync(target);
 if((process.platform==='win32'?real.toLowerCase()!==target.toLowerCase():real!==target)||fs.lstatSync(target).isSymbolicLink()||!fs.lstatSync(target).isDirectory())throw Error('UNSAFE_LOCAL_RUNTIME');
 const name=process.platform==='win32'?'Start-CLI.cmd':'Start-CLI.sh';
 const body=process.platform==='win32'
  ?'@echo off\r\nsetlocal\r\nset "APP=%~dp0..\\..\\..\\.."\r\nif exist "%APP%\\tools\\node\\node.exe" (\r\n  "%APP%\\tools\\node\\node.exe" "%APP%\\scripts\\consumer-run.mjs" '+id+' '+version+'\r\n) else (\r\n  node.exe "%APP%\\scripts\\consumer-run.mjs" '+id+' '+version+'\r\n)\r\nif errorlevel 1 pause\r\n'
  :'#!/bin/sh\nset -eu\nDIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexec node "$DIR/../../../../scripts/consumer-run.mjs" '+id+' '+version+'\n';
 fs.writeFileSync(path.join(target,name),body,{flag:'wx',mode:0o700});
 return name;
}
