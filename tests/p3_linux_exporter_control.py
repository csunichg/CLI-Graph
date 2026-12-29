"""Cloud Linux native controlled fixture. No model calls or session data."""
import json, os, signal, subprocess, sys, tempfile, time
from pathlib import Path
BASE=Path(__file__).resolve().parent.parent
EXE=BASE/'build/p1-linux-process-exporter'
TICKS=os.sysconf('SC_CLK_TCK')
CHILD="import os,pathlib,sys,time\np=pathlib.Path(sys.argv[1]);p.write_text(str(os.getpid()))\nwhile not p.with_suffix('.stop').exists():time.sleep(.01)\n"
ROOT="import subprocess,sys\nsubprocess.run(['/bin/sh','-c','\"$1\" \"$2\" \"$3\" & wait','fixture',sys.executable,sys.argv[1],sys.argv[2]],check=True)\n"
def await_marker(p):
    end=time.monotonic()+4
    while time.monotonic()<end:
        try:return int(p.read_text())
        except (FileNotFoundError,ValueError):time.sleep(.01)
    raise RuntimeError('marker missing')
def oracle(pid):
    f=Path('/proc/'+str(pid)+'/stat').read_text().rsplit(')',1)[1].split()
    return int(f[1]),int(f[19])*1000//TICKS*1000
def cleanup(p):
    if p and p.poll() is None:
        os.killpg(p.pid,signal.SIGTERM);p.wait(timeout=5)
def one():
    with tempfile.TemporaryDirectory(prefix='p1-linux-',dir=BASE/'tests') as tmp:
        d=Path(tmp);(d/'child.py').write_text(CHILD);(d/'root.py').write_text(ROOT)
        a=b=watch=None
        try:
            pl=d/'child.pid';ql=d/'independent.pid'
            a=subprocess.Popen([sys.executable,str(d/'root.py'),str(d/'child.py'),str(pl)],cwd=d,start_new_session=True)
            b=subprocess.Popen([sys.executable,str(d/'child.py'),str(ql)],cwd=d,start_new_session=True)
            child=await_marker(pl);other=await_marker(ql);shell,childStart=oracle(child);rootPid,shellStart=oracle(shell);_,rootStart=oracle(a.pid);_,otherStart=oracle(other)
            assert rootPid==a.pid and other==b.pid
            watch=subprocess.Popen([str(EXE),'--watch','7','--pid',str(a.pid),'--pid',str(child),'--pid',str(other)],cwd=BASE,stdout=subprocess.PIPE,text=True,start_new_session=True)
            first=json.loads(watch.stdout.readline());rows={r['pid']:r for r in first['rows']}
            assert first['scope']=='controlled-fixture'
            assert rows[child]['parent_pid']==shell and rows[child]['parent_start_time_us']==shellStart and rows[child]['start_time_us']==childStart
            assert rows[shell]['parent_pid']==a.pid and rows[shell]['parent_start_time_us']==rootStart
            assert rows[other]['start_time_us']==otherStart and rows[other]['parent_pid'] not in {a.pid,shell,child}
            pl.with_suffix('.stop').touch();assert a.wait(timeout=4)==0
            snapshots=[first]+[json.loads(line) for line in watch.stdout if line.strip()];assert watch.wait(timeout=8)==0
            assert len(snapshots)==7
            events=[(s['sequence'],e) for s in snapshots for e in s['exit_evidence']]
            assert all(e['pid']!=other for _,e in events)
            assert all(any(r['pid']==other and r['start_time_us']==otherStart for r in s['rows']) for s in snapshots)
            for seq,e in events:
                assert e['evidence']=='two_complete_native_listings_missing' and e['second_missing_sequence']==seq
                assert e['second_missing_sequence']==e['first_missing_sequence']+1
                for n in (e['first_missing_sequence'],seq):
                    assert snapshots[n-1]['native_listing_complete']
                    assert not any(r['pid']==e['pid'] and r['start_time_us']==e['start_time_us'] for r in snapshots[n-1]['rows'])
            ql.with_suffix('.stop').touch();assert b.wait(timeout=4)==0
            return {'ancestry':'PASS','independent':'PASS','native_complete':sum(s['native_listing_complete'] for s in snapshots),'snapshots':len(snapshots),'child_exit_emitted':any(e['pid']==child for _,e in events),'root_exit_emitted':any(e['pid']==rootPid for _,e in events),'false_exit':False}
        finally:
            cleanup(watch);cleanup(a);cleanup(b)
if __name__=='__main__':
    cases=[one() for _ in range(5)]
    print(json.dumps({'evidence_class':'cloud_Linux_controlled_real_OS_synthetic_roles','groups':len(cases),'ancestry_pass':sum(x['ancestry']=='PASS' for x in cases),'independent_pass':sum(x['independent']=='PASS' for x in cases),'exit_confirmed_groups':sum(x['child_exit_emitted'] and x['root_exit_emitted'] for x in cases),'cases':cases},indent=2))
