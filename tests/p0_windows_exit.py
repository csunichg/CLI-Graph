"""Controlled native exit test; only two owned Python children per group; no AI."""
import json, subprocess, sys, time
from pathlib import Path

BASE=Path(__file__).resolve().parent.parent
SDK=BASE/'tools/dotnet10/dotnet.exe'
PROBE=BASE/'upstream/agent-speed/windows/tools/AgentSpeed.Probe/bin/Debug/net10.0/AgentSpeed.Probe.dll'
FLAGS=getattr(subprocess,'CREATE_NO_WINDOW',0)

def one():
    children=[]; watcher=None
    try:
        for _ in range(2):
            children.append(subprocess.Popen([sys.executable,'-c','import sys; sys.stdin.read(1)'],
                cwd=BASE,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=FLAGS))
        a,b=children
        watcher=subprocess.Popen([str(SDK),str(PROBE),'p0-processes','--watch','6','--pid',str(a.pid),'--pid',str(b.pid)],
            cwd=BASE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf-8',creationflags=FLAGS)
        first=json.loads(watcher.stdout.readline())
        targets={r['pid']:r for r in first['rows'] if r['role']=='target'}
        assert first['native_listing_complete'] and first['scope']=='controlled-fixture'
        assert set(targets)=={a.pid,b.pid}
        known=targets[a.pid]['start_time_us']; other=targets[b.pid]['start_time_us']
        assert not first['exit_evidence']
        a.stdin.write(b'x');a.stdin.flush();assert a.wait(timeout=4)==0
        rest=[json.loads(line) for line in watcher.stdout if line.strip()]
        assert watcher.wait(timeout=8)==0
        shots=[first]+rest
        assert len(shots)==6
        assert all(s['native_listing_complete'] and s['quality']=='complete_os_listing' for s in shots)
        absent=[s['sequence'] for s in shots if not any(r['pid']==a.pid and r['start_time_us']==known for r in s['rows'])]
        assert len(absent)>=2 and absent[1]==absent[0]+1
        events=[(s['sequence'],e) for s in shots for e in s['exit_evidence']]
        assert len(events)==1,events
        emitted,ev=events[0]
        assert emitted==absent[1] and ev['pid']==a.pid and ev['start_time_us']==known
        assert ev['first_missing_sequence']==absent[0] and ev['second_missing_sequence']==absent[1]
        assert ev['evidence']=='two_complete_native_listings_missing' and ev['harness']=='controlled-fixture'
        assert all(any(r['pid']==b.pid and r['start_time_us']==other for r in s['rows']) for s in shots)
        assert b.poll() is None
        b.stdin.write(b'x');b.stdin.flush();assert b.wait(timeout=4)==0
        return {'snapshots':len(shots),'exit_identity':{'pid':a.pid,'start_time_us':known},'independent_identity':{'pid':b.pid,'start_time_us':other},'first_absent':absent[0],'exit_emitted':emitted,'other_false_exit':False}
    finally:
        # Never address arbitrary system PIDs; only Popen handles from this test.
        if watcher is not None and watcher.poll() is None:
            watcher.terminate();watcher.wait(timeout=5)
        for c in children:
            if c.poll() is None:
                c.terminate();c.wait(timeout=5)

if __name__=='__main__':
    rows=[one() for _ in range(3)]
    print(json.dumps({'evidence_class':'controlled_real_windows_os', 'groups':len(rows),'passed':len(rows),'results':rows},indent=2))
