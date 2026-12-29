"""Windows P0 controlled-process oracle. Synthetic roles; no AI models or transcript data."""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path

HERE=Path(__file__).resolve().parent
BASE=HERE.parent
SDK=BASE/'tools/dotnet10/dotnet.exe'
PROBE=BASE/'upstream/agent-speed/windows/tools/AgentSpeed.Probe/bin/Debug/net10.0/AgentSpeed.Probe.dll'
FLAGS=getattr(subprocess,'CREATE_NO_WINDOW',0)
SELF=str(Path(__file__).resolve())

def proc(args, **kw):
    return subprocess.Popen(args, creationflags=FLAGS, **kw)

def worker(role, d):
    d=Path(d)
    (d/(role+'.pid')).write_text(str(os.getpid()))
    if role in ('root','bridge'):
        next_role='bridge' if role=='root' else 'child'
        ch=proc([sys.executable,SELF,next_role,str(d)], cwd=d)
        return ch.wait(timeout=45)
    end=time.monotonic()+40
    while not (d/(role+'.stop')).exists() and time.monotonic()<end:
        time.sleep(.01)
    return 0

def marker(d, role):
    limit=time.monotonic()+6
    while time.monotonic()<limit:
        try:return int((d/(role+'.pid')).read_text())
        except (OSError,ValueError):time.sleep(.01)
    raise RuntimeError('missing '+role+' marker')

def probe(ids):
    args=[str(SDK),str(PROBE),'p0-processes']
    for pid in ids: args+=['--pid',str(pid)]
    r=subprocess.run(args,cwd=BASE,creationflags=FLAGS,capture_output=True,text=True,timeout=12,check=True)
    doc=json.loads(r.stdout.strip())
    assert doc['quality']=='complete_os_listing', doc['quality']
    assert doc['scope']=='controlled-fixture'
    return {row['pid']:row for row in doc['rows']}

def oracle(ids):
    f=' OR '.join('ProcessId = '+str(p) for p in ids)
    cmd=("$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process -Filter '"+f+"' -Property ProcessId,ParentProcessId,CreationDate | Select-Object @{n='pid';e={$_.ProcessId}},@{n='ppid';e={$_.ParentProcessId}}) | ConvertTo-Json -Compress")
    r=subprocess.run(['pwsh','-NoProfile','-NonInteractive','-Command',cmd],creationflags=FLAGS,capture_output=True,text=True,timeout=12,check=True)
    x=json.loads(r.stdout.strip())
    return {row['pid']:row['ppid'] for row in (x if isinstance(x,list) else [x])}

def one(i):
    with tempfile.TemporaryDirectory(prefix='p0-win-fixture-',dir=HERE) as tmp:
        d=Path(tmp); a=b=None
        try:
            a=proc([sys.executable,SELF,'root',str(d)],cwd=d)
            b=proc([sys.executable,SELF,'independent',str(d)],cwd=d)
            root,bridge,child,other=[marker(d,k) for k in ('root','bridge','child','independent')]
            assert root==a.pid and other==b.pid
            rows=probe([root,child,other])
            control=oracle([root,bridge,child,other])
            assert rows[child]['parent_pid']==bridge==control[child]
            assert rows[bridge]['parent_pid']==root==control[bridge]
            assert rows[child]['parent_start_time_us']==rows[bridge]['start_time_us']
            assert rows[bridge]['parent_start_time_us']==rows[root]['start_time_us']
            assert rows[other]['parent_pid'] not in (root,bridge,child)
            assert control[other] not in (root,bridge,child)
            (d/'child.stop').touch()
            a.wait(timeout=12)
            second=probe([root,child,other])
            assert child not in second and root not in second and other in second and (d/'child.pid').exists()
            (d/'independent.stop').touch(); b.wait(timeout=12)
            return {'case':i,'upstream_os_identity_vs_cim':'PASS','shell_like_intermediate_ancestry':'PASS','independent_same_directory':'PASS','live_dead_marker_retained':'PASS'}
        finally:
            for n in ('child','independent'):(d/(n+'.stop')).touch()
            for p in (a,b):
                if p is not None:
                    try:p.wait(timeout=15)
                    except subprocess.TimeoutExpired:
                        # Only a process created by this fixture, never a user task.
                        p.terminate(); p.wait(timeout=5)

if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1] in ('root','bridge','child','independent'):
        sys.exit(worker(sys.argv[1],sys.argv[2]))
    n=int(sys.argv[1]) if len(sys.argv)>1 else 20
    if not 1<=n<=20: raise ValueError('count 1..20')
    cases=[one(i+1) for i in range(n)]
    print(json.dumps({'scope':'controlled Windows OS processes; not genuine CLI runtime or delegation','passed':len(cases),'total':n,'cases':cases},indent=2))
