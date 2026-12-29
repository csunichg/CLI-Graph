// Public regression entry point. Uses a new disposable home and synthetic fixtures.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--native')) {
  console.error('Usage: node scripts/verify-public.mjs [--native]');
  process.exit(2);
}
if (!['win32', 'linux', 'darwin'].includes(process.platform)) {
  console.error('Public verification currently targets Windows, Linux and experimental macOS.');
  process.exit(2);
}
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-graph-public-'));
const env = {};
// Keep only OS/runtime lookup and temporary directory variables. No model/API credentials,
// user config, proxy credentials or NODE_OPTIONS are forwarded to the test processes.
const allowed = new Set(['PATH','PATHEXT','SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','TEMP','TMP','TMPDIR','PROGRAMFILES','PROGRAMFILES(X86)','PROGRAMW6432','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','LANG','LC_ALL','DOTNET_ROOT','DOTNET_ROOT_X64']);
for (const [k,v] of Object.entries(process.env)) if (allowed.has(k.toUpperCase())) env[k] = v;
for (const dir of ['config','data','cache','appdata','localappdata','dotnet']) fs.mkdirSync(path.join(home,dir));
Object.assign(env, {
  HOME: home, USERPROFILE: home, APPDATA: path.join(home,'appdata'), LOCALAPPDATA: path.join(home,'localappdata'),
  XDG_CONFIG_HOME: path.join(home,'config'), XDG_DATA_HOME: path.join(home,'data'), XDG_CACHE_HOME: path.join(home,'cache'),
  DOTNET_CLI_HOME: path.join(home,'dotnet'), DOTNET_CLI_TELEMETRY_OPTOUT:'1', DOTNET_NOLOGO:'1',
});
const run = (cmd, commandArgs) => {
  console.log(`\n> ${path.basename(cmd)} ${commandArgs.join(' ')}`);
  const result = spawnSync(cmd, commandArgs, {cwd:root,env,stdio:'inherit',shell:false,timeout:180000});
  if (result.error) throw result.error;
  if (result.signal || result.status!==0) throw new Error(`verification failed: status=${result.status}, signal=${result.signal}`);
};
try {
  let relativeTests = fs.readdirSync(path.join(root,'tests')).filter(name=>name.endsWith('.test.mjs')).sort().map(name=>`tests/${name}`);
  // The Darwin integration is experimental. Existing Windows/Linux module
  // install fixtures assert x64-specific asset names and are not Mac acceptance.
  if(process.platform==='darwin')relativeTests=relativeTests.filter(p=>/tests\/(macos-sessions|macos-integration|migrate-selection|attention-view|receipt-flow|receipt-map|task-receipts|task-timeline|usage-snapshot|process-collapse|process-view|process-resources|project-view|problem-report)\.test\.mjs$/.test(p));
  if (!relativeTests.length) throw new Error('No public unit tests found');
  run(process.execPath,['--test', ...relativeTests]);
  if (process.platform==='linux') run('python3',['-B','tests/linux-desktop-recovery-smoke.py']);
  if (args.includes('--native')) {
    if(process.platform==='linux') run(process.execPath,['tests/modular-native-smoke.mjs']);
    else if(process.platform==='darwin')run(process.execPath,['tests/macos-native-smoke.mjs']);
    else {
      run('dotnet.exe',['build/modular-windows-probe/ModularWindowsProbe.dll','--self-test']);
      run(process.execPath,['tests/windows-modular-native-smoke.mjs']);
    }
  }
  console.log('\nPublic fixture verification passed. No model calls were requested.');
} catch (err) {
  console.error(err.message);
  process.exitCode=1;
} finally {
  fs.rmSync(home,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
