#!/usr/bin/env python3
"""Assemble a new Linux desktop candidate ONLY from locally verified fresh builds.

Two steps: --prepare-base fresh.zip, then fresh.zip output-dir --expected-base-sha256 HEX.
Both validate source allowlists, nested manifests, pinned indexes and source identity.
The historical v0.5.0 framework ZIP pin is retained solely for legacy evidence verification.
No user data, installed CLI or runtime package is read, executed, downloaded or copied.
"""
import argparse
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LEGACY_SHA = "1dee6c20083619143bb2a73389f30940bb4b9c49053a3d39f89832c575ab7880"
IDS = ("dsh", "kimi-code", "minimax-code")
TOPS = {"core", "process-dlc", *(v + "-session" for v in IDS)}
MAX_FILE = 16 * 1024 * 1024
MAX_TOTAL = 128 * 1024 * 1024
MAX_ENTRIES = 300
HEX = re.compile(r"[a-f0-9]{64}")
EXEC = {"core/build/modular-linux-process-exporter", "core/build/codex-linux-session-adapter", *(v + "-session/bin/" + v + "-linux-session-adapter" for v in IDS)}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def safe_name(s):
    require(isinstance(s, str) and s and not s.startswith("/") and "\\" not in s
            and all(ord(c) >= 32 and ord(c) != 127 for c in s), "UNSAFE_PATH")
    parts = s.split("/")
    require(all(p not in ("", ".", "..") and ":" not in p and not p.endswith((" ", ".")) for p in parts), "UNSAFE_PATH")
    require(not any(p in ("data", ".codex", ".dsh", ".kimi", ".git", "node_modules", "__pycache__") for p in parts), "FORBIDDEN_PATH")
    return PurePosixPath(s)


def local_file(p):
    # Resolve every ancestor through canonical project/staging paths; reject a
    # symlink at any level, hardlinked input, nonregular files or oversized files.
    p = Path(os.path.abspath(p))
    require(p.resolve() == p, "NONCANONICAL_OR_SYMLINK_INPUT: " + str(p))
    st = p.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and st.st_size <= MAX_FILE, "UNSAFE_INPUT_FILE")
    b = p.read_bytes()
    require(len(b) == st.st_size, "INPUT_SIZE_CHANGED")
    return b


def local_dir(p):
    p = Path(os.path.abspath(p))
    require(p.resolve() == p and p.is_dir() and not p.is_symlink(), "UNSAFE_INPUT_DIRECTORY")
    return p


def source(rel):
    return local_file(ROOT / safe_name(rel))


def digest_record(rec, b):
    require(isinstance(rec.get("size"), int) and not isinstance(rec["size"], bool)
            and rec["size"] == len(b) and HEX.fullmatch(rec.get("sha256", ""))
            and sha(b) == rec["sha256"], "TRUSTED_INDEX_DIGEST_MISMATCH")


def json_bytes(b):
    # Refuse duplicate keys and nonstandard JSON constants.
    def pairs(xs):
        d = {}
        for k, v in xs:
            require(k not in d, "DUPLICATE_JSON_KEY")
            d[k] = v
        return d
    def constant(_):
        raise ValueError("INVALID_JSON_CONSTANT")
    return json.loads(b.decode("utf-8"), object_pairs_hook=pairs, parse_constant=constant)


def expected():
    listed = json.loads(subprocess.check_output(
        ["node", "scripts/build-core-preview.mjs", "--with-sessions", "--list-files"], cwd=ROOT, text=True))
    require(isinstance(listed, list) and len(listed) == len(set(listed)) and "LICENSE" in listed, "INVALID_SOURCE_ALLOWLIST")
    for path in listed:
        safe_name(path)
    process = json_bytes(source("modules/release-index-v1.json"))
    native = json_bytes(source("modules/native-session-index-v1.json"))
    require(set(p["id"] for p in process["packages"]) == set(IDS) and len(process["packages"]) == 3, "PROCESS_INDEX_SCOPE")
    require(set(p["id"] for p in native["companions"]) == set(IDS) and len(native["companions"]) == 3, "SESSION_INDEX_SCOPE")
    names = {"core/" + rel for rel in listed}
    names.update(("core/README.txt", "core/SHA256SUMS.txt"))
    for p in process["packages"]:
        require(p["filename"] == p["id"] + "-" + p["version"] + ".dlc.json", "INVALID_PROCESS_FILENAME")
        names.add("process-dlc/" + p["filename"])
    for p in native["companions"]:
        for f in p["files"]:
            names.add(p["id"] + "-session/" + f["path"])
    for n in names:
        safe_name(n)
    return listed, process, native, names


def verify_manifest(data, prefix, legacy_unlisted=False):
    key = prefix + "/SHA256SUMS.txt"
    require(key in data, "MISSING_MANIFEST")
    names = {n[len(prefix)+1:] for n in data if n.startswith(prefix + "/") and n != key}
    rows = {}
    for line in data[key].decode("utf-8").splitlines():
        h, sep, n = line.partition("  ")
        safe_name(n)
        require(sep and HEX.fullmatch(h) and n not in rows, "INVALID_MANIFEST_ROW")
        rows[n] = h
    if legacy_unlisted:
        # The exact historical ZIP pin includes 17 additional public test files
        # outside the older core SHA manifest. This exception is audit-only and
        # never applies to freshly generated packages.
        extra = names - set(rows)
        require(set(rows) <= names and len(extra) == 17 and all(n.startswith("tests/") for n in extra), "LEGACY_MANIFEST_PATH_SET")
    else:
        require(set(rows) == names, "MANIFEST_PATH_SET_MISMATCH: " + prefix)
    for n, h in rows.items():
        require(sha(data[prefix + "/" + n]) == h, "MANIFEST_DIGEST_MISMATCH: " + prefix + "/" + n)


def check_elf(b):
    require(len(b) >= 64 and b[:6] == b"\x7fELF\x02\x01" and b[6] == 1
            and int.from_bytes(b[18:20], "little") == 62
            and int.from_bytes(b[16:18], "little") in (2, 3), "INVALID_NATIVE_ELF")


def verify_fresh(data):
    listed, process, native, names = expected()
    require(set(data) == names, "FRESH_BASE_PATH_SET_MISMATCH")
    require(len(data) <= MAX_ENTRIES and sum(map(len, data.values())) <= MAX_TOTAL, "CAPACITY")
    for prefix in ("core", *(v + "-session" for v in IDS)):
        verify_manifest(data, prefix)
    # Trusted source identity anchors every runtime file and native binary.
    for n in listed:
        require(data["core/" + n] == source(n), "CORE_NOT_CURRENT_TRUSTED_SOURCE: " + n)
    for n in ("README.txt", "SHA256SUMS.txt"):
        require(data["core/" + n] == source("dist/core-linux-x64-session-preview/" + n), "CORE_NOT_CURRENT_GENERATED_BUILD: " + n)
    lic = source("LICENSE")
    require(data["core/LICENSE"] == lic and b"Copyright (c) 2026 M3artyer" in lic, "FIRST_PARTY_LICENSE")
    for p in process["packages"]:
        b = data["process-dlc/" + p["filename"]]
        digest_record(p, b)
        require(json_bytes(b)["manifest"]["license"] == "MIT", "NON_MIT_DESCRIPTOR")
        require(b == source("dist/dlc/" + p["filename"]), "DESCRIPTOR_NOT_CURRENT_BUILD")
    digest_record(native["codex_builtin"], data["core/" + native["codex_builtin"]["entrypoint"]])
    for p in native["companions"]:
        pref = p["id"] + "-session/"
        for f in p["files"]:
            digest_record(f, data[pref + f["path"]])
        b = data[pref + p["entrypoint"]]
        check_elf(b)
        require(b == source("build/" + PurePosixPath(p["entrypoint"]).name), "COMPANION_NOT_CURRENT_BUILD")
        m = json_bytes(data[pref + "manifest.json"])
        require(m["license"] == "MIT" and m["module_id"] == p["id"] and m["version"] == p["version"]
                and m["platform"] == "linux-x64" and m["entrypoint"] == p["entrypoint"]
                and m["sha256"] == sha(b) and m["bytes"] == len(b), "COMPANION_MANIFEST_MISMATCH")
        require(lic in data[pref + "README.txt"], "COMPANION_LICENSE_MISSING")
        require(data[pref + "libraries/AgentSpeed-MIT.txt"] == source("libraries/AgentSpeed-MIT.txt"), "UPSTREAM_LICENSE_CHANGED")
        require(data[pref + "THIRD_PARTY_NOTICES.md"] == source("THIRD_PARTY_NOTICES.md"), "NOTICE_CHANGED")
    for n in EXEC:
        check_elf(data[n])
    # Reuse product's validators as a second independent structure/digest check.
    # Temporary staging contains only already-validated input, never user data.
    with tempfile.TemporaryDirectory(prefix="cli-graph-base-verify-") as tmp:
        stage = Path(tmp)
        write_tree(stage, data)
        cmd = """import fs from 'node:fs'; import path from 'node:path';
import {DeclarativeModuleStore} from './modules/module-store.mjs';
import {NativeSessionStore} from './modules/native-session-store.mjs';
const root=process.argv[1], core=path.join(root,'core');
const s=new DeclarativeModuleStore(core), n=new NativeSessionStore(core);
for(const id of ['dsh','kimi-code','minimax-code']){
 const x=s.entry(id);s.check(fs.readFileSync(path.join(root,'process-dlc',x.filename)),id);
 n.checkPackage(id,path.join(root,id+'-session'));
}
n.verifyBuiltin();"""
        subprocess.run(["node", "--input-type=module", "-e", cmd, str(stage)], cwd=ROOT, check=True)
    return data


def source_tree(folder, names):
    folder = local_dir(folder)
    observed = set()
    for p in folder.rglob("*"):
        rel = p.relative_to(folder).as_posix()
        safe_name(rel)
        require(not p.is_symlink() and p.resolve() == p.absolute(), "UNSAFE_INPUT_TREE")
        if p.is_file():
            observed.add(rel)
        elif p.is_dir():
            require(any(n.startswith(rel + "/") for n in names), "UNEXPECTED_DIRECTORY")
        else:
            raise ValueError("UNSAFE_INPUT_TREE")
    require(observed == names, "LOCAL_BUILD_PATH_SET_MISMATCH: " + str(folder))
    return {n: local_file(folder / n) for n in sorted(names)}


def fresh_from_build():
    _, _, _, names = expected()
    data = {}
    for prefix, folder in [("core", "core-linux-x64-session-preview"), ("process-dlc", "dlc"),
                           *((v + "-session", v + "-linux-x64-session-preview") for v in IDS)]:
        wanted = {n[len(prefix)+1:] for n in names if n.startswith(prefix + "/")}
        for n, b in source_tree(ROOT / "dist" / folder, wanted).items():
            data[prefix + "/" + n] = b
    return verify_fresh(data)


def read_zip(base, expected_sha):
    require(HEX.fullmatch(expected_sha or ""), "EXPLICIT_BASE_SHA256_REQUIRED")
    raw = local_file(base)
    require(sha(raw) == expected_sha, "BASE_ARCHIVE_SHA256_MISMATCH")
    result = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos = z.infolist()
        require(0 < len(infos) <= MAX_ENTRIES and sum(i.file_size for i in infos) <= MAX_TOTAL, "CAPACITY")
        folded = set()
        for i in infos:
            n = i.filename
            rel = safe_name(n)
            require(i.orig_filename == n and len(rel.parts) >= 2 and rel.parts[0] in TOPS and not i.is_dir()
                    and n.casefold() not in folded and not i.flag_bits & 1
                    and i.file_size <= MAX_FILE and i.file_size > 0, "UNSAFE_ARCHIVE_ENTRY")
            mode = (i.external_attr >> 16) & 0xFFFF
            require(stat.S_IFMT(mode) in (0, stat.S_IFREG), "ARCHIVE_NONREGULAR_ENTRY")
            folded.add(n.casefold())
            result[n] = z.read(i)
            require(len(result[n]) == i.file_size, "ARCHIVE_SIZE_MISMATCH")
    return result


def mode(n):
    return 0o755 if n in EXEC or n.endswith(".sh") else 0o644


def write_tree(out, data):
    for rel, b in sorted(data.items()):
        path = out / safe_name(rel)
        path.parent.mkdir(parents=True, exist_ok=True)
        require(path.resolve().is_relative_to(out.resolve()), "OUTPUT_ESCAPE")
        with path.open("xb") as f:
            f.write(b)
        path.chmod(mode(rel))


def write_base(output, data):
    require(output.suffix == ".zip" and not output.exists() and not output.is_symlink(), "OUTPUT_EXISTS_OR_NOT_ZIP")
    require(output.parent.resolve() == output.parent.absolute() and output.parent.is_dir(), "UNSAFE_OUTPUT_PARENT")
    with output.open("xb") as f, zipfile.ZipFile(f, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for n, b in sorted(data.items()):
            i = zipfile.ZipInfo(n, (1980, 1, 1, 0, 0, 0))
            i.compress_type = zipfile.ZIP_DEFLATED
            i.external_attr = (stat.S_IFREG | mode(n)) << 16
            z.writestr(i, b)
    print("fresh base ZIP SHA256", sha(local_file(output)))


def manifest(data):
    return "".join(sha(b) + "  " + n + "\n" for n, b in sorted(data.items())).encode()


def assemble(base, out, version, expected_sha):
    require(re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?", version), "INVALID_VERSION")
    require(base != out and not out.exists() and not out.is_symlink() and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", out.name), "OUTPUT_EXISTS_OR_UNSAFE_NAME")
    tar = Path(str(out) + ".tar.gz")
    require(not tar.exists() and not tar.is_symlink(), "OUTPUT_ARCHIVE_EXISTS")
    data = verify_fresh(read_zip(base, expected_sha))
    for name, target in (
        ("Start-Desktop-Linux.sh", "Start-Desktop-Linux.sh"),
        ("Start-Web-Linux.sh", "Start-Easy-Linux.sh"),
        ("Start-Tray-Linux.sh", "Start-Tray-Linux.sh"),
        ("Install-Desktop-Shortcut.sh", "Install-Desktop-Shortcut.sh"),
        ("Remove-Desktop-Shortcut.sh", "Remove-Desktop-Shortcut.sh"),
    ):
        data[name] = ('#!/usr/bin/env sh\nset -eu\ncd "$(dirname "$0")"\nexec ./core/' + target + ' "$@"\n').encode()
    data["LICENSE"] = data["core/LICENSE"]
    data["README-FIRST.txt"] = (f"""CLI Graph {version} Linux x64 / PRIVATE ENGINEERING CANDIDATE

New project source uses MIT. Public binary distribution requires independent review and authorization.
Requirements: system Node 22+, Python 3, GTK3 and WebKitGTK 4.1; compatible native C/C++ runtime.
Run ./Start-Desktop-Linux.sh --check before launch to see ABI and dependency diagnostics.
Start-Desktop-Linux.sh opens native workbench. Start-Web-Linux.sh retains the Web fallback.
Optional Start-Tray-Linux.sh is separate; Start-Desktop-Linux.sh --tray requires Welcome consent
and a compatible tray host. Normal window close stops its own Graph service. Host loss stops
a hidden tray-owned service. No automatic model calls or vendor CLI installation.
Install-Desktop-Shortcut.sh optionally adds a current-user app menu entry; Remove-Desktop-Shortcut.sh removes it.
Basic observation begins only after Welcome consent. Per-tool session/Token observation is explicitly selected.
Verify the trusted archive digest, then sha256sum -c SHA256SUMS.txt.
This fresh package retains the verified source-derived core and separately pinned companions.
Actual graphical and ABI support must be retested for newly compiled binaries before release.
""").encode()
    data["SHA256SUMS.txt"] = manifest(data)
    # Build reproducible tar metadata (no current clock, host IDs or source paths).
    require(out.parent.resolve() == out.parent.absolute() and out.parent.is_dir(), "UNSAFE_OUTPUT_PARENT")
    with tempfile.TemporaryDirectory(prefix=".cli-graph-stage-", dir=out.parent) as tmp:
        stage = Path(tmp) / out.name
        stage.mkdir()
        write_tree(stage, data)
        archive = Path(tmp) / "archive.tar.gz"
        with archive.open("xb") as f, gzip.GzipFile(fileobj=f, mode="wb", filename="", mtime=0) as gz, tarfile.open(fileobj=gz, mode="w", format=tarfile.USTAR_FORMAT) as tf:
            dirs = {out.name}
            for n in data:
                parent = PurePosixPath(out.name) / PurePosixPath(n).parent
                while str(parent) != ".":
                    dirs.add(str(parent)); parent = parent.parent
            for n in sorted(dirs):
                info = tarfile.TarInfo(n); info.type = tarfile.DIRTYPE; info.mode = 0o755; info.mtime = 0
                tf.addfile(info)
            for n, b in sorted(data.items()):
                info = tarfile.TarInfo(out.name + "/" + n); info.size = len(b); info.mode = mode(n); info.mtime = 0
                tf.addfile(info, io.BytesIO(b))
        # Exclusive output creation, never silently overwrite an existing package.
        os.mkdir(out)
        try:
            write_tree(out, data)
            with tar.open("xb") as f:
                f.write(archive.read_bytes())
        except Exception:
            # Leave any failed staging output for explicit review, not destructive cleanup.
            raise
    print("immutable package paths", len(data))
    print("package sha256", sha(local_file(tar)))


def verify_legacy(base):
    data = read_zip(base, LEGACY_SHA)
    require(len(data) == 98, "LEGACY_PATH_COUNT")
    for prefix in ("core", *(v + "-session" for v in IDS)):
        verify_manifest(data, prefix, legacy_unlisted=(prefix == "core"))
    print("historical base SHA256 verified; evidence only, not a new MIT package", LEGACY_SHA)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("base", nargs="?", type=Path)
    p.add_argument("output", nargs="?", type=Path)
    p.add_argument("--expected-base-sha256")
    p.add_argument("--version", default="v0.5.3")
    p.add_argument("--prepare-base", type=Path)
    p.add_argument("--verify-legacy-base", type=Path)
    a = p.parse_args()
    if a.prepare_base is not None:
        require(a.base is None and a.output is None and a.verify_legacy_base is None and a.expected_base_sha256 is None, "CONFLICTING_MODE")
        write_base(Path(os.path.abspath(a.prepare_base)), fresh_from_build())
    elif a.verify_legacy_base is not None:
        require(a.base is None and a.output is None and a.expected_base_sha256 is None, "CONFLICTING_MODE")
        verify_legacy(Path(os.path.abspath(a.verify_legacy_base)))
    else:
        require(a.base is not None and a.output is not None, "BASE_AND_OUTPUT_REQUIRED")
        assemble(Path(os.path.abspath(a.base)), Path(os.path.abspath(a.output)), a.version, a.expected_base_sha256)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        raise SystemExit("PACKAGING_REFUSED: " + str(e))
