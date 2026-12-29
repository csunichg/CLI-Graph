"""P3 Windows controlled native discovery latency, no CLI models."""
import json, math, subprocess, sys
from pathlib import Path
BASE=Path(__file__).resolve().parent.parent
SDK=BASE/'tools/dotnet10/dotnet.exe'
PROBE=BASE/'upstream/agent-speed/windows/tools/AgentSpeed.Probe/bin/Debug/net10.0/AgentSpeed.Probe.dll'
FLAGS=getattr(subprocess,'CREATE_NO_WINDOW',0)
latencies=[]
for _ in range(20):
    child=subprocess.Popen([sys.executable,'-c','import sys; sys.stdin.read(1)'],cwd=BASE,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=FLAGS)
    try:
        r=subprocess.run([str(SDK),str(PROBE),'p0-processes','--pid',str(child.pid)],cwd=BASE,capture_output=True,text=True,encoding='utf8',creationflags=FLAGS,timeout=10,check=True)
        s=json.loads(r.stdout.strip())
        assert s['scope']=='controlled-fixture' and s['native_listing_complete']
        rows=[x for x in s['rows'] if x['pid']==child.pid and x['role']=='target']
        assert len(rows)==1
        delay=s['observed_at_ms']-rows[0]['start_time_us']/1000
        assert 0<=delay<10000
        latencies.append(round(delay,3))
        child.stdin.write(b'x');child.stdin.flush();assert child.wait(timeout=5)==0
    finally:
        if child.poll() is None:
            child.terminate();child.wait(timeout=5)
rank=sorted(latencies);p95=rank[math.ceil(0.95*len(rank))-1]
print(json.dumps({'evidence_class':'controlled_real_windows_os','metric':'creation_to_first_native_PID_snapshot_including_probe_startup','not_measured':'real CLI classification or live UI end-to-end','samples':len(latencies),'p50_ms':rank[math.ceil(0.5*len(rank))-1],'p95_ms':p95,'max_ms':max(rank),'target_p95_ms':2000,'pass':p95<=2000,'samples_ms':latencies},indent=2))
assert p95<=2000
