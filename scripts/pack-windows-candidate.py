"""Archive only generated, hash-checked Windows preview files; never local data."""
from pathlib import Path, PurePosixPath
import argparse, hashlib, json, re, stat, zipfile

def digest(data):
    return hashlib.sha256(data).hexdigest()

def safe(name):
    parts = name.split("/")
    reserved = {"CON","PRN","AUX","NUL"} | {f"{v}{n}" for v in ("COM","LPT") for n in range(1,10)}
    if any(not p or p in (".", "..") or p.endswith((" ", "."))
           or any(c in ':\\<>|"?*' or ord(c) < 32 for c in p)
           or p.split(".",1)[0].upper() in reserved for p in parts):
        raise ValueError("unsafe member name")
    return PurePosixPath(name)

def regular(root, name):
    p = root.joinpath(*safe(name).parts)
    st = p.lstat()
    if (p.is_symlink() or not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or
            getattr(st, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT or
            not p.resolve().is_relative_to(root)):
        raise ValueError("unsafe file " + name)
    return p

def rows(root, manifest):
    out = {}
    folded = set()
    for line in regular(root, manifest).read_text(encoding="utf-8").splitlines():
        h, name = line.split("  ", 1)
        safe(name)
        if not re.fullmatch("[a-f0-9]{64}", h) or name.casefold() in folded or name == manifest:
            raise ValueError("bad manifest")
        folded.add(name.casefold())
        p = regular(root, name)
        if digest(p.read_bytes()) != h:
            raise ValueError("digest mismatch " + name)
        out[name] = p
    out[manifest] = regular(root, manifest)
    actual = {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_symlink() or not p.is_dir()}
    if actual != set(out):
        raise ValueError("unexpected or missing member " + str(sorted(actual ^ set(out))))
    return out

def zip_exact(out, files):
    if out.exists():
        raise ValueError("output already exists")
    folded = set()
    for name in files:
        safe(name)
        if name.casefold() in folded:
            raise ValueError("case-insensitive duplicate")
        folded.add(name.casefold())
    created = False
    try:
        with out.open("xb") as raw:
            created = True
            with zipfile.ZipFile(raw, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
                for name, p in sorted(files.items()):
                    info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
                    info.compress_type = zipfile.ZIP_DEFLATED
                    info.external_attr = 0o100644 << 16
                    z.writestr(info, p.read_bytes())
        with zipfile.ZipFile(out) as z:
            if z.testzip() or set(z.namelist()) != set(files):
                raise ValueError("ZIP readback failed")
            for name, p in files.items():
                if digest(z.read(name)) != digest(p.read_bytes()):
                    raise ValueError("ZIP readback mismatch")
    except BaseException:
        if created:
            out.unlink(missing_ok=True)
        raise
    print(json.dumps({"archive":out.name, "sha256":digest(out.read_bytes()), "files":len(files)}, sort_keys=True))

def framework(source, out):
    dist = source/"dist"
    files = {}
    dirs = {"core":"core-windows-x64-session-preview",
            **{v+"-session":v+"-windows-x64-session-preview" for v in ("dsh","kimi-code","minimax-code")}}
    for label, dirname in dirs.items():
        r = (dist/dirname).resolve()
        if not r.is_relative_to(dist.resolve()) or (dist/dirname).is_symlink():
            raise ValueError("unsafe framework folder")
        files.update({label+"/"+name:p for name,p in rows(r,"SHA256SUMS.txt").items()})
    index = json.loads(regular(source,"modules/release-index-windows-v1.json").read_text(encoding="utf-8"))
    packages = {p["id"]:p for p in index["packages"]}
    ids = {"dsh","kimi-code","minimax-code"}
    if set(packages)!=ids or len(index["packages"])!=3:
        raise ValueError("unexpected process DLC inventory")
    for vendor in sorted(ids):
        pkg = packages[vendor]
        name = vendor+"-0.1.0.dlc.json"
        if pkg["filename"]!=name:
            raise ValueError("unexpected process DLC filename")
        p = regular(dist.resolve(),"windows-process-dlc/"+name)
        if p.stat().st_size!=pkg["size"] or digest(p.read_bytes())!=pkg["sha256"]:
            raise ValueError("unverified process DLC")
        files["process-dlc/"+name] = p
    zip_exact(out, files)

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("kind", choices=["framework","portable"])
    p.add_argument("root", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    root = a.root.resolve()
    output = a.output.resolve()
    if output.is_relative_to(root):
        raise ValueError("archive must be outside source/input directory")
    if a.kind == "framework":
        framework(root, output)
    else:
        zip_exact(output, rows(root, "PORTABLE-SHA256SUMS.txt"))
