import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,32);
export function platformIdentity(){
  if(process.platform!=='win32')throw new Error('WINDOWS_NATIVE_ONLY');
  const host_id='h-'+hash(os.hostname()+'\0'+os.userInfo().username);
  const cmd="(Get-CimInstance Win32_OperatingSystem -Property LastBootUpTime).LastBootUpTime.ToUniversalTime().ToString('o')";
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,encoding:'utf8',timeout:5000,maxBuffer:32768});
  const value=r.stdout?.trim();
  if(r.status===0&&value&&Number.isFinite(Date.parse(value)))return {host_id,boot_id:'b-'+hash(value),boot_identity:'windows_last_boot_time'};
  return {host_id,boot_id:'unverified-'+randomUUID(),boot_identity:'isolated_service_run'};
}
