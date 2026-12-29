#!/usr/bin/env python3
"""Project an independently verified full desktop candidate into a slim one.

No network, release modification, vendor CLI execution, or input mutation.
All optional module binaries/descriptors are removed from the new package;
the unchanged core's pinned metadata still verifies explicit on-demand installs.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import tarfile
import zipfile

VENDORS = ("dsh", "kimi-code", "minimax-code")
OPTIONAL = {"process-dlc", *(v + "-session" for v in VENDORS)}
WINDOWS_BULK = {"Install-All-DLCs.cmd", "Start-Portable-All-Tools.cmd", "Start-Portable-All-Sessions.cmd"}
WINDOWS_FILES = WINDOWS_BULK | {"CLI-Graph.exe", "CLI-Graph.dll", "CLI-Graph.deps.json",
    "CLI-Graph.runtimeconfig.json", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
    "WebView2Loader.dll", "Start-Portable-Graph.cmd", "Start-Portable-Easy.cmd", "Start-Portable-Tray.cmd",
    "Start-Portable-Sessions.cmd", "PORTABLE-README.txt", "RUNTIME-PINS.json", "PORTABLE-SHA256SUMS.txt"}
LINUX_FILES = {"Start-Desktop-Linux.sh", "Start-Web-Linux.sh", "Start-Tray-Linux.sh",
    "Install-Desktop-Shortcut.sh", "Remove-Desktop-Shortcut.sh", "LICENSE", "README-FIRST.txt", "SHA256SUMS.txt"}
HEX = re.compile(r"[0-9a-f]{64}")
LIMIT = 650 * 1024 * 1024

def require(ok, code):
    if not ok:
        raise ValueError(code)

def digest(p):
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()

def safe_name(name):
    parts = name.split("/")
    reserved = {"CON", "PRN", "AUX", "NUL"} | {f"{v}{i}" for v in ("COM", "LPT") for i in range(1, 10)}
    require(parts and all(p and p not in (".", "..") and not p.endswith((" ", ".")) and
                          not any(c in ':\\<>|"?*' or ord(c) < 32 for c in p) and
                          p.split(".", 1)[0].upper() not in reserved for p in parts), "UNSAFE_MEMBER_PATH")
    require(not any(p.casefold() in (".git", ".codex", ".agents", ".aws", "data", "node_modules", "__pycache__")
                    or p.lower().startswith(".env") for p in parts), "LOCAL_OR_PRIVATE_PATH")
    return PurePosixPath(name)

def node(p, directory=False):
    s = p.lstat()
    require(not p.is_symlink() and not getattr(s, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT,
            "UNSAFE_FILE_TYPE")
    require(stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode) and s.st_nlink == 1,
            "UNSAFE_FILE_TYPE")
    return s

def inventory(root):
    result = {}
    folded = set()
    total = 0
    for parent, dirs, files in os.walk(root, followlinks=False):
        parent = Path(parent)
        node(parent, True)
        for d in dirs:
            p = parent / d
            safe_name(p.relative_to(root).as_posix())
            node(p, True)
        for f in files:
            p = parent / f
            name = p.relative_to(root).as_posix()
            safe_name(name)
            s = node(p)
            require(name.casefold() not in folded, "DUPLICATE_MEMBER_PATH")
            folded.add(name.casefold())
            total += s.st_size
            require(total <= LIMIT and len(result) < 10000 and s.st_size <= 128 * 1024 * 1024, "PACKAGE_CAPACITY")
            result[name] = p
    return result

def parse_manifest(path):
    require(path.stat().st_size <= 2 * 1024 * 1024, "MANIFEST_SIZE")
    rows = {}
    folded = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        h, name = line.split("  ", 1)
        safe_name(name)
        require(HEX.fullmatch(h) and name.casefold() not in folded, "INVALID_MANIFEST")
        rows[name] = h
        folded.add(name.casefold())
    return rows

def validate(root, platform, expected):
    windows = platform == "win32-x64"
    mf = "PORTABLE-SHA256SUMS.txt" if windows else "SHA256SUMS.txt"
    allowed = WINDOWS_FILES if windows else LINUX_FILES
    files = inventory(root)
    require(mf in files and HEX.fullmatch(expected) and digest(files[mf]) == expected, "MANIFEST_DIGEST_MISMATCH")
    rows = parse_manifest(files[mf])
    require(set(rows) == set(files) - {mf}, "MANIFEST_INVENTORY_MISMATCH")
    for name, p in files.items():
        parts = name.split("/")
        require((len(parts) == 1 and name in allowed) or (len(parts) > 1 and parts[0] in
                ({"core", "licenses"} | OPTIONAL if windows else {"core"} | OPTIONAL)), "UNEXPECTED_ROOT_MEMBER")
        if name != mf:
            require(digest(p) == rows[name], "FILE_DIGEST_MISMATCH")
    require(allowed.issubset(files), "MISSING_DESKTOP_LAUNCHER")
    required = {"core/SHA256SUMS.txt", "core/modules/remote-process-release-v1.json",
                "core/modules/remote-process-dlc.mjs", "core/modules/remote-native-session.mjs",
                "core/modules/native-session-envelope.mjs", "core/modules/consumer-setup.mjs",
                "core/ui/index.html", "core/ui/app.js", "core/LICENSE"}
    required.update({"core/graph/windows-core-server.mjs", "core/tools/node/node.exe",
                     "core/tools/dotnet10/dotnet.exe", "core/modules/windows-session-index-v1.json",
                     "core/modules/release-index-windows-v1.json", "licenses/WebView2-LICENSE.txt",
                     "licenses/WebView2-NOTICE.txt"} if windows else
                    {"core/graph/core-server.mjs", "core/collector/linux/desktop/desktop.py",
                     "core/modules/native-session-index-v1.json", "core/modules/release-index-v1.json"})
    require(required.issubset(files), "MISSING_CORE_MEMBER")
    core_rows = parse_manifest(files["core/SHA256SUMS.txt"])
    require(all("core/" + n in rows and rows["core/" + n] == h for n, h in core_rows.items()), "CORE_MANIFEST_MISMATCH")
    tag_doc = json.loads(files["core/modules/remote-process-release-v1.json"].read_bytes())
    require(set(tag_doc) == {"schema_version", "release_tag"} and tag_doc["schema_version"] == 1 and
            (tag_doc["release_tag"] is None or isinstance(tag_doc["release_tag"], str) and
             re.fullmatch(r"v(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})(?:-preview)?", tag_doc["release_tag"])),
            "INVALID_PINNED_RELEASE")
    process = json.loads(files["core/modules/" + ("release-index-windows-v1.json" if windows else "release-index-v1.json")].read_bytes())
    native = json.loads(files["core/modules/" + ("windows-session-index-v1.json" if windows else "native-session-index-v1.json")].read_bytes())
    require(native["platform"] == platform and sorted(p["id"] for p in process["packages"]) == sorted(VENDORS) and
            sorted(p["id"] for p in native["companions"]) == sorted(VENDORS), "WRONG_DLC_INVENTORY")
    expected_optional = {}
    for p in process["packages"]:
        require(p["platforms"] == [platform], "WRONG_PROCESS_PLATFORM")
        require(p["filename"] == p["id"] + "-" + p["version"] + ".dlc.json", "INVALID_PROCESS_FILENAME")
        name = "process-dlc/" + p["filename"]
        safe_name(name)
        require(name not in expected_optional, "DUPLICATE_OPTIONAL_PATH")
        expected_optional[name] = (p["size"], p["sha256"])
    for p in native["companions"]:
        for f in p["files"]:
            name = p["id"] + "-session/" + f["path"]
            safe_name(name)
            require(name not in expected_optional, "DUPLICATE_OPTIONAL_PATH")
            expected_optional[name] = (f["size"], f["sha256"])
    actual = {n for n in files if n.split("/", 1)[0] in OPTIONAL}
    require(actual == set(expected_optional), "OPTIONAL_INVENTORY_MISMATCH")
    for n, (size, h) in expected_optional.items():
        require(files[n].stat().st_size == size and rows[n] == h, "OPTIONAL_PIN_MISMATCH")
    return files, rows, mf, tag_doc["release_tag"], actual

def slim_readme(platform, tag):
    launch = "CLI-Graph.exe (native window) or Start-Portable-Easy.cmd (browser fallback)" if platform == "win32-x64" else "./Start-Desktop-Linux.sh (native window) or ./Start-Web-Linux.sh (browser fallback)"
    runtime = "The bundled Node-only and .NET runtime plus OS-installed WebView2 support the Windows app." if platform == "win32-x64" else "Linux requires Node.js 22+, Python 3 and compatible native libraries; use the desktop --check command."
    remote = ("Downloads are disabled in this engineering candidate because no release tag is pinned. Use the trusted full offline package or verified local import." if tag is None else
              f"The core pins release {tag}. If the reviewed matching assets are available, use the tool panel or monitoring scope dialog to explicitly download and verify optional components.")
    return (f"CLI Graph {platform} — slim private engineering candidate\n\n"
            f"Open {launch}. {runtime}\n"
            "The Codex observation core is included; optional DSH, Kimi and MiniMax process/session components are intentionally absent. No vendor CLI or account is required to open, skip setup, and use the paused workbench.\n"
            f"{remote}\n"
            "Downloaded observation modules stay disabled until separately enabled. Session observation requires independent consent. Vendor CLI installation and authentication remain official-vendor steps. No automatic model call, global install, login, or cloud service.\n"
            "The complete offline candidate remains available separately. Verify the archive digest and packaged file checksums; this new candidate is not an approved public release. Do not redistribute core/data/.\n").encode()

def archive(root, out, platform):
    files = inventory(root)
    created = False
    try:
        with out.open("xb") as raw:
            created = True
            if platform == "win32-x64":
                with zipfile.ZipFile(raw, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
                    for n, p in sorted(files.items()):
                        info = zipfile.ZipInfo(n, date_time=(2020, 1, 1, 0, 0, 0))
                        info.compress_type = zipfile.ZIP_DEFLATED
                        info.external_attr = 0o100644 << 16
                        with z.open(info, "w") as dest, p.open("rb") as src:
                            shutil.copyfileobj(src, dest)
            else:
                with gzip.GzipFile(fileobj=raw, mode="wb", filename="", mtime=0) as gz, tarfile.open(fileobj=gz, mode="w", format=tarfile.USTAR_FORMAT) as t:
                    for n, p in sorted(files.items()):
                        info = tarfile.TarInfo(root.name + "/" + n)
                        info.size = p.stat().st_size
                        info.mode = 0o755 if p.stat().st_mode & 0o111 else 0o644
                        with p.open("rb") as f:
                            t.addfile(info, f)
        # Verify archive bytes and scope, without extracting untrusted paths.
        def hash_stream(src):
            h = hashlib.sha256()
            for b in iter(lambda: src.read(1024*1024), b""):
                h.update(b)
            return h.hexdigest()
        if platform == "win32-x64":
            with zipfile.ZipFile(out) as z:
                require(len(z.namelist()) == len(files) and set(z.namelist()) == set(files), "ARCHIVE_INVENTORY_MISMATCH")
                for n, p in files.items():
                    with z.open(n) as f:
                        require(hash_stream(f) == digest(p), "ARCHIVE_READBACK_MISMATCH")
        else:
            with tarfile.open(out, "r:gz") as t:
                entries = t.getmembers()
                require(len(entries) == len(files) and all(m.isfile() for m in entries) and
                        {m.name for m in entries} == {root.name+"/"+n for n in files}, "ARCHIVE_INVENTORY_MISMATCH")
                for n, p in files.items():
                    with t.extractfile(root.name+"/"+n) as f:
                        require(hash_stream(f) == digest(p), "ARCHIVE_READBACK_MISMATCH")
    except BaseException:
        if created:
            out.unlink(missing_ok=True)
        raise

def build(full, output, platform, expected):
    require(platform in ("linux-x64", "win32-x64"), "INVALID_PLATFORM")
    require(not full.is_symlink() and not output.is_symlink(), "UNSAFE_PACKAGE_ROOT")
    full = full.resolve(strict=True)
    output = output.absolute()
    require(output.parent.resolve(strict=True) == output.parent and not output.is_relative_to(full) and
            not full.is_relative_to(output) and not output.exists() and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", output.name),
            "NEW_DISTINCT_OUTPUT_REQUIRED")
    target = Path(str(output) + (".zip" if platform == "win32-x64" else ".tar.gz"))
    require(not target.exists() and not target.is_symlink(), "OUTPUT_ARCHIVE_EXISTS")
    files, trusted, mf, tag, optional = validate(full, platform, expected)
    windows = platform == "win32-x64"
    omitted = optional | (WINDOWS_BULK if windows else set())
    readme = "PORTABLE-README.txt" if windows else "README-FIRST.txt"
    output.mkdir()
    try:
        for n, p in files.items():
            if n in omitted or n in (mf, readme):
                continue
            q = output / n
            q.parent.mkdir(parents=True, exist_ok=True)
            node(p)
            shutil.copyfile(p, q)
            q.chmod(0o755 if not windows and p.stat().st_mode & 0o111 else 0o644)
            require(digest(q) == trusted[n], "COPY_VERIFICATION_FAILED")
        (output / readme).write_bytes(slim_readme(platform, tag))
        rows = inventory(output)
        (output / mf).write_text("".join(digest(p) + "  " + n + "\n" for n,p in sorted(rows.items())), encoding="utf-8", newline="\n")
        # The manifest inside the core is untouched; all trust metadata remains.
        require(digest(output/"core/SHA256SUMS.txt") == trusted["core/SHA256SUMS.txt"], "CORE_CHANGED")
        archive(output, target, platform)
    except BaseException:
        shutil.rmtree(output)
        raise
    return {"platform":platform, "release_tag":tag, "archive":target.name, "sha256":digest(target),
            "omitted_optional_files":len(optional), "omitted_optional_bytes":sum(files[n].stat().st_size for n in optional),
            "published":False}

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("full", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--platform", required=True, choices=("linux-x64","win32-x64"))
    p.add_argument("--expected-manifest-sha256", required=True)
    a = p.parse_args()
    try:
        print(json.dumps(build(a.full, a.output, a.platform, a.expected_manifest_sha256), sort_keys=True))
    except (ValueError, OSError, KeyError, TypeError) as e:
        p.exit(1, "SLIM_PACKAGING_REFUSED: " + type(e).__name__ + "\n")
