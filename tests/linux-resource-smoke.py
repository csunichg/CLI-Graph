"""Resource sample on our controlled packaged Graph children, not all host processes."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT/"collector/linux/tray"))
from graph_control import GraphController
CLK = os.sysconf("SC_CLK_TCK")

def descendants(pid):
    found = set()
    todo = [pid]
    while todo:
        p = todo.pop()
        if p in found: continue
        try:
            ids = (Path("/proc")/str(p)/"task"/str(p)/"children").read_text().split()
        except FileNotFoundError:
            if not (Path("/proc")/str(p)/"stat").exists():
                continue
            # Some container procfs implementations omit task/children.
            # ps output is restricted to our exact parent's direct children.
            result=subprocess.run(["ps","--ppid",str(p),"-o","pid="],capture_output=True,text=True,check=False)
            ids=result.stdout.split() if result.returncode==0 else []
        found.add(p)
        todo.extend(map(int, ids))
    return found

def counters(pid):
    rows = {}
    for p in descendants(pid):
        try:
            stat = (Path("/proc")/str(p)/"stat").read_text().rsplit(")",1)[1].split()
            status = (Path("/proc")/str(p)/"status").read_text().splitlines()
            rss = next(int(line.split()[1]) for line in status if line.startswith("VmRSS:"))
            rows[(p, stat[19])] = (int(stat[11])+int(stat[12]), rss)
        except (FileNotFoundError, StopIteration, IndexError):
            continue
    return rows

def sample(g, secs=8):
    at = time.monotonic()
    first = counters(g.child.pid)
    assert first
    samples = [sum(row[1] for row in first.values())]
    for _ in range(secs):
        time.sleep(1)
        g.state()
        samples.append(sum(row[1] for row in counters(g.child.pid).values()))
    final = counters(g.child.pid)
    assert set(first)==set(final), "Owned children restarted, sample not comparable"
    elapsed = time.monotonic()-at
    cpu = sum(final[k][0]-first[k][0] for k in first)/CLK/elapsed*100
    return {"seconds": round(elapsed,2), "owned_processes":len(first), "cpu_percent_one_core":round(cpu,2),
            "rss_sum_mib_peak":round(max(samples)/1024,2)}

def wait_count(g, n):
    for _ in range(60):
        if len(descendants(g.child.pid)) == n: return
        time.sleep(.1)
    raise AssertionError("Unexpected owned process count")

def main():
    with tempfile.TemporaryDirectory(prefix="graph-resource-",dir=ROOT/"build") as tmp:
        tmp=Path(tmp);core=tmp/"core";home=tmp/"home";home.mkdir()
        shutil.copytree(ROOT/"dist/core-linux-x64-session-preview",core)
        for src,dst in [("codex",".codex"),("dsh",".dsh"),("kimi",".kimi-code"),("minimax/home/.minimax",".minimax"),("minimax/home/.minimax-work",".minimax-work")]:
            shutil.copytree(ROOT/"upstream/agent-speed/spec/fixtures"/src,home/dst)
        old_env=os.environ.copy()
        # Every session source is a copied public fixture. No actual profiles.
        for k in ["HOME","CODEX_HOME","DSH_HOME","KIMI_CODE_HOME","MINIMAX_DATA_DIR","MAVIS_DATA_DIR"]:
            os.environ.pop(k,None)
        os.environ.update(HOME=str(home),CODEX_HOME=str(home/".codex"),DSH_HOME=str(home/".dsh"),
                          KIMI_CODE_HOME=str(home/".kimi-code"),MINIMAX_DATA_DIR=str(home/".minimax"))
        try:
            ids=["dsh","kimi-code","minimax-code"]
            for id in ids:
                def run(*args):
                    return json.loads(subprocess.check_output(["node","scripts/dlc.mjs",*args],cwd=core,text=True))
                assert run("install",id,str(ROOT/"dist/dlc"/(id+"-0.1.0.dlc.json")))["status"]=="installed_disabled"
                assert run("install-session",id,str(ROOT/"dist"/(id+"-linux-x64-session-preview")))["status"]=="installed_disabled"
            flags=[x for id in ids for x in ("--dlc",id)]
            results={}
            for name,options,count in [("process_only",flags,2),("four_fixture_sessions",flags+["--sessions"]+[x for id in ids for x in ("--session-dlc",id)],6)]:
                g=GraphController(options,core)
                try:
                    wait_count(g,count)
                    time.sleep(2)
                    results[name]=sample(g)
                    g.control(True);wait_count(g,1)
                    results[name]["pause_owned_processes"]=len(descendants(g.child.pid))
                    g.control(False);wait_count(g,count)
                    results[name]["resume_owned_processes"]=len(descendants(g.child.pid))
                finally:
                    g.close()
                assert g.child.returncode==0
            print(json.dumps({"linux_controlled_resource_sample":results,"rss_measure":"sum of RSS (shared pages may be counted twice)","model_calls":0}))
        finally:
            os.environ.clear();os.environ.update(old_env)
if __name__=="__main__":main()
