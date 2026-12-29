#!/usr/bin/env python3
"""Adversarial local QA for a source-derived MIT base. No runtime or model execution."""
import argparse
import hashlib
import json
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/build-linux-desktop-candidate.py"
def sha(b): return hashlib.sha256(b).hexdigest()
def run(*args):
    return subprocess.run([sys.executable, "-O", str(SCRIPT), *map(str,args)], cwd=ROOT, capture_output=True, text=True, timeout=15)
def good(*args):
    r = run(*args)
    assert r.returncode == 0, r.stdout+r.stderr
    return r
def refuse(out, *args):
    r = run(*args)
    assert r.returncode != 0 and "PACKAGING_REFUSED" in r.stderr and not out.exists() and not Path(str(out)+".tar.gz").exists(), r.stdout+r.stderr
def main():
    p=argparse.ArgumentParser();p.add_argument("base",type=Path);p.add_argument("sha");p.add_argument("--legacy",type=Path);a=p.parse_args()
    base=a.base.resolve();assert sha(base.read_bytes())==a.sha
    with tempfile.TemporaryDirectory(prefix="fresh-linux-package-test-") as td:
        tmp=Path(td)
        # Same source/base + same archive root basename produces identical ZIP/tar bytes.
        prepared=tmp/"prepared.zip"
        good("--prepare-base",prepared)
        assert prepared.read_bytes()==base.read_bytes()
        for i in (1,2):
            parent=tmp/str(i);parent.mkdir()
            good(base,parent/"candidate","--expected-base-sha256",a.sha,"--version","v0.5.3-rc3")
        one=(tmp/"1/candidate.tar.gz").read_bytes();two=(tmp/"2/candidate.tar.gz").read_bytes()
        assert one==two
        with tarfile.open(tmp/"1/candidate.tar.gz","r:gz") as t:
            fs={m.name.removeprefix("candidate/"):t.extractfile(m).read() for m in t.getmembers() if m.isfile()}
        rows=dict((n,h) for h,n in (l.split("  ",1) for l in fs["SHA256SUMS.txt"].decode().splitlines()))
        assert set(rows)==set(fs)-{"SHA256SUMS.txt"} and all(sha(fs[n])==h for n,h in rows.items())
        assert fs["LICENSE"]==fs["core/LICENSE"] and "core/collector/linux/tray/logo.argb" in fs
        out=tmp/"refused"
        refuse(out,base,out)
        refuse(out,base,out,"--expected-base-sha256","0"*64)
        with zipfile.ZipFile(base) as z:
            original={i.filename:z.read(i) for i in z.infolist()}
        def rebuild(data,prefix):
            data[prefix+"/SHA256SUMS.txt"]="".join(sha(v)+"  "+n.removeprefix(prefix+"/")+"\n" for n,v in sorted(data.items()) if n.startswith(prefix+"/") and n!=prefix+"/SHA256SUMS.txt").encode()
        def bad(name,change,extra=None):
            d=dict(original);change(d);p=tmp/(name+".zip")
            with zipfile.ZipFile(p,"w",zipfile.ZIP_DEFLATED) as z:
                for n,b in sorted(d.items()):z.writestr(n,b)
                if extra is not None:
                    i=zipfile.ZipInfo(extra);i.external_attr=(stat.S_IFLNK|0o777)<<16;z.writestr(i,b"target")
            refuse(out,p,out,"--expected-base-sha256",sha(p.read_bytes()))
        bad("corrupt-core",lambda d:d.__setitem__("core/ui/index.html",b"corrupt"))
        def coherent_core(d):
            d["core/ui/index.html"]+=b"tamper";rebuild(d,"core")
        bad("coherent-core",coherent_core)
        def coherent_readme(d):
            d["core/README.txt"]+=b"tamper";rebuild(d,"core")
        bad("coherent-readme",coherent_readme)
        def corrupt_descriptor(d):
            n=next(n for n in d if n.startswith("process-dlc/"));d[n]+=b" "
        bad("descriptor",corrupt_descriptor)
        def coherent_native(d):
            n="dsh-session/bin/dsh-linux-session-adapter";d[n]+=b"tamper";rebuild(d,"dsh-session")
        bad("native-rehashed",coherent_native)
        def index(d):
            n="core/modules/native-session-index-v1.json"; x=json.loads(d[n]);x["companions"][0]["version"]="0.9.9-dev";d[n]=json.dumps(x).encode();rebuild(d,"core")
        bad("index-rehashed",index)
        bad("extra",lambda d:d.__setitem__("core/data/session.jsonl",b"synthetic"))
        bad("missing",lambda d:d.pop("core/LICENSE"))
        bad("traversal",lambda d:d.__setitem__("core/../escape",b"x"))
        bad("casefold",lambda d:d.__setitem__("CORE/README.txt",b"x"))
        bad("symlink",lambda d:None,extra="core/extra-link")
        # Cannot overwrite existing valid output.
        r=run(base,tmp/"1/candidate","--expected-base-sha256",a.sha);assert r.returncode!=0
        if a.legacy:
            legacy=a.legacy.resolve();good("--verify-legacy-base",legacy)
            refuse(out,legacy,out,"--expected-base-sha256",sha(legacy.read_bytes()))
        print("PASS: deterministic prepare + tar, full package manifest, root license and RC3 icon; 14 fresh rejection/overwrite cases and legacy audit-only mode")
if __name__=="__main__":main()
