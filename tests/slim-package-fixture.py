"""Synthetic package projection tests, no vendor software, remote service or model."""
from pathlib import Path
import hashlib
import json
import importlib.util
import tempfile
import unittest
import zipfile
import tarfile
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("slimpkg", ROOT/"scripts/build-slim-candidate.py")
slim=importlib.util.module_from_spec(spec); spec.loader.exec_module(slim)

def sha(b): return hashlib.sha256(b).hexdigest()
def write(root,n,b=b"fixture"):
    p=root/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b);return p
def manifest(root,name):
    p=root/name
    rows={x.relative_to(root).as_posix():sha(x.read_bytes()) for x in root.rglob("*") if x.is_file() and x!=p}
    p.write_text("".join(h+"  "+n+"\n" for n,h in sorted(rows.items())),encoding="utf-8",newline="\n")
    return sha(p.read_bytes())
def fixture(root,platform):
    windows=platform=="win32-x64"; root.mkdir()
    mf="PORTABLE-SHA256SUMS.txt" if windows else "SHA256SUMS.txt"
    for n in (slim.WINDOWS_FILES if windows else slim.LINUX_FILES)-{mf}:write(root,n)
    for n in ("modules/remote-process-dlc.mjs","modules/remote-native-session.mjs","modules/native-session-envelope.mjs",
        "modules/consumer-setup.mjs","ui/index.html","ui/app.js","LICENSE"):
        write(root,"core/"+n)
    for n in (("graph/windows-core-server.mjs","tools/node/node.exe","tools/dotnet10/dotnet.exe") if windows else
        ("graph/core-server.mjs","collector/linux/desktop/desktop.py")):write(root,"core/"+n)
    if windows:
        write(root,"licenses/WebView2-LICENSE.txt");write(root,"licenses/WebView2-NOTICE.txt")
    write(root,"core/modules/remote-process-release-v1.json",b'{"schema_version":1,"release_tag":null}\n')
    proc,comp=[],[]
    for id in slim.VENDORS:
        filename=id+"-0.1.0.dlc.json";p=write(root,"process-dlc/"+filename)
        proc.append(dict(id=id,version="0.1.0",filename=filename,size=p.stat().st_size,sha256=sha(p.read_bytes()),platforms=[platform]))
        p=write(root,id+"-session/manifest.json")
        comp.append(dict(id=id,files=[dict(path="manifest.json",size=p.stat().st_size,sha256=sha(p.read_bytes()))]))
    write(root,"core/modules/"+("release-index-windows-v1.json" if windows else "release-index-v1.json"),json.dumps({"packages":proc}).encode())
    write(root,"core/modules/"+("windows-session-index-v1.json" if windows else "native-session-index-v1.json"),json.dumps({"platform":platform,"companions":comp}).encode())
    manifest(root/"core","SHA256SUMS.txt")
    return mf,manifest(root,mf)

class Slim(unittest.TestCase):
    def test_both_platforms_deterministic_and_immutable(self):
        for platform in ("linux-x64","win32-x64"):
            with tempfile.TemporaryDirectory() as td:
                base=Path(td).resolve();full=base/"full";mf,h=fixture(full,platform)
                for i in (1,2):
                    parent=base/str(i);parent.mkdir()
                    out=parent/"slim";result=slim.build(full,out,platform,h)
                    self.assertEqual(result["omitted_optional_files"],6);self.assertFalse(result["published"]);self.assertIsNone(result["release_tag"])
                    self.assertTrue((full/"process-dlc").is_dir());self.assertFalse((out/"process-dlc").exists())
                    self.assertEqual(slim.digest(out/"core/SHA256SUMS.txt"),slim.digest(full/"core/SHA256SUMS.txt"))
                    if platform=="win32-x64":
                        self.assertFalse((out/"Install-All-DLCs.cmd").exists())
                        self.assertTrue((out/"CLI-Graph.exe").exists())
                        with zipfile.ZipFile(parent/"slim.zip") as z:self.assertNotIn("dsh-session/manifest.json",z.namelist())
                    else:
                        self.assertTrue((out/"Start-Desktop-Linux.sh").exists())
                        with tarfile.open(parent/"slim.tar.gz","r:gz") as t:self.assertNotIn("slim/dsh-session/manifest.json",[m.name for m in t])
                ext=".zip" if platform=="win32-x64" else ".tar.gz"
                self.assertEqual((base/"1"/("slim"+ext)).read_bytes(),(base/"2"/("slim"+ext)).read_bytes())
                self.assertEqual(slim.digest(full/mf),h)
                with self.assertRaises(ValueError):slim.build(full,base/"1/slim",platform,h)
    def test_refuse_untrusted_or_changed_input(self):
        for mutator in ("hash","unlisted","bad-optional","private","unknown-root","missing","link"):
            with tempfile.TemporaryDirectory() as td:
                base=Path(td).resolve();full=base/"full";mf,h=fixture(full,"linux-x64");out=base/"out"
                if mutator=="hash":h="0"*64
                if mutator=="unlisted":write(full,"extra.txt")
                if mutator=="bad-optional":write(full,"process-dlc/dsh-0.1.0.dlc.json",b"modified");h=manifest(full,mf)
                if mutator=="private":write(full,"core/data/local-session.jsonl");h=manifest(full,mf)
                if mutator=="unknown-root":write(full,"arbitrary/script");h=manifest(full,mf)
                if mutator=="missing":(full/"core/ui/index.html").unlink();h=manifest(full,mf)
                if mutator=="link":
                    try:(full/"link").symlink_to(full/"core/LICENSE")
                    except OSError:continue
                    h=manifest(full,mf)
                with self.assertRaises((ValueError,OSError)):slim.build(full,out,"linux-x64",h)
                self.assertFalse(out.exists());self.assertFalse(Path(str(out)+".tar.gz").exists())
if __name__=="__main__":unittest.main(verbosity=2)
