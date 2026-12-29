"""Assemble a native desktop preview from an immutable Windows portable package.
The output uses the existing web UI/core, exact bundled runtimes, and WinForms/WebView2
shell. Mutable data and previous settings are never copied.
"""
from pathlib import Path, PurePosixPath
import argparse, hashlib, json, shutil, stat, zipfile

SDK_SHA="911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60"
SDK_VERSION="1.0.3650.58"
SDK_URL="https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3650.58/microsoft.web.webview2.1.0.3650.58.nupkg"
FILES=["CLI-Graph.exe","CLI-Graph.dll","CLI-Graph.deps.json","CLI-Graph.runtimeconfig.json",
       "Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","WebView2Loader.dll"]

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def safe_rel(rel):
    p=PurePosixPath(rel)
    if not rel or p.is_absolute() or ".." in p.parts or "\\" in rel or ":" in rel or rel.startswith("core/data/"):
        raise ValueError("invalid immutable path "+rel)
    return p
def verify_file(base, rel, expected):
    p=base.joinpath(*safe_rel(rel).parts)
    if not p.is_file() or not p.resolve().is_relative_to(base) or p.is_symlink() or (getattr(p.stat(),"st_file_attributes",0)&stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError("invalid file "+rel)
    if sha(p)!=expected: raise ValueError("digest mismatch "+rel)
    return p
def inventory(path):
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if line.strip():
            digest,rel=line.split("  ",1)
            if len(digest)!=64: raise ValueError("invalid digest")
            yield digest,rel
def manifest(path, base, rels):
    path.write_text("".join(sha(base/r)+"  "+r+"\n" for r in sorted(rels)),encoding="utf-8",newline="\n")
def portable_readme():
    return "CLI Graph v0.5.3 — Windows x64 portable desktop preview (private)\n==============================================================\n\nGET STARTED / 开始使用\n1. Extract the entire ZIP to a normal local folder. Do not copy only the EXE.\n2. Double-click CLI-Graph.exe. The welcome page starts with monitoring paused.\n3. Click Start to begin local, read-only process observation.\n\nMISSING WEBVIEW2 / 独立窗口打不开\nThe independent window requires Microsoft Edge WebView2 Runtime (Evergreen).\nIf missing, the app displays two choices:\n- Open browser version: immediately opens the same local session in the\n  configured browser. No extra install is needed. Keep CLI Graph open or hide\n  it to its tray; closing it stops the local service.\n- Microsoft official download guide: opens the official Runtime page only when\n  clicked; choose the x64 Evergreen bootstrapper or offline standalone\n  installer yourself. Restart CLI Graph after Runtime installation.\n  https://developer.microsoft.com/en-us/microsoft-edge/webview2/\nNo automatic WebView2 download/install, administrator escalation, or system\nruntime replacement. Start-Portable-Easy.cmd also remains available if the\nnative shell cannot be started at all.\n\nWINDOW & BACKGROUND\nUse the system tray to open the workspace, explicitly hide while it keeps\nrunning, restart the owned local service, or exit. Closing the window exits the\nowned service. If the local service stops unexpectedly, the app shows an\nexplicit restart button. Restart creates a fresh local session, pauses\nmonitoring, and returns to the welcome page. No automatic restart of tools or\nmodel calls. Confirm before restarting/exiting while an installer is running.\nDo not run the other launchers concurrently in the same portable folder.\n\nOTHER LAUNCHERS / 高级入口\nStart-Portable-Easy.cmd — same browser-based beginner workflow.\nStart-Portable-Graph.cmd — Codex-only process observer, no private sessions.\nStart-Portable-Tray.cmd — optional legacy tray/browser workflow.\nInstall-All-DLCs.cmd — install the bundled local process/session observation\nmodules in the disabled state. No vendor CLI is installed by this script.\nStart-Portable-All-Tools.cmd — select all bundled process modules.\nStart-Portable-Sessions.cmd — explicitly opt into the Codex anonymous session\nobserver; not required for normal process-only use.\nStart-Portable-All-Sessions.cmd — explicitly opt into all bundled session\nmodules. Only use if you want session metadata observed.\nIndividual process modules can be selected with --dlc dsh, --dlc kimi-code or\n--dlc minimax-code. This portable build provides official CLI installation guidance instead\nof automatic npm installation; no sign-in or automatic model calls.\n\nLOCAL DATA & PRIVACY\nThe embedded browser profile is private to this portable app at\ncore/data/desktop-webview2, not your system Edge profile. The native workbench\nonly loads its generated local origin; approved official help links can open\nthe default browser on explicit clicks. Optional anonymous history retention\nis off by default. Diagnostic/history JSON exports ask where to save.\nThe app does not modify global PATH, existing Node/.NET installations, or\nvendor CLI versions. A second desktop launch of this directory is rejected.\nDo not distribute core/data/ (local settings, optional retained metadata,\ninstall records, and embedded browser profile).\n\nDISTRIBUTION & SUPPORT\nWindows x64 and an installed compatible WebView2 Runtime are required for the\nnative window; browser version remains usable without the WebView2 Runtime.\nNode executable and .NET runtime bytes are bundled; npm, npx and Corepack\nare deliberately not bundled. Microsoft WebView2 SDK 1.0.3650.58\nis included, not the separate WebView2 Runtime. See RUNTIME-PINS.json and\nlicenses/WebView2-{LICENSE,NOTICE}.txt plus the original runtime notices under\ncore/tools. PORTABLE-SHA256SUMS.txt covers immutable packaged files; runtime\ndata created after launch is not included.\nThis is a private engineering candidate. New project source uses MIT.\nPublic binary release requires artifact-specific review and owner approval.\n\nMONITORING MODE / Monitoring Scope\nAfter Start, select basic or task/Token monitoring in the workbench. Choose tools and explicitly confirm local session metadata scope. No tool is preselected. Returning to basic stops session observation and clears associated memory. Separate optional session companions are verified, installed disabled and enabled only by separate consent. Collector reconnect never reruns external CLI/model work. No automatic installation; incompatibility shows exact checks, manual recheck and official help.\n"

def main():
    pa=argparse.ArgumentParser(description=__doc__)
    pa.add_argument("base",type=Path);pa.add_argument("published",type=Path)
    pa.add_argument("sdk_nupkg",type=Path);pa.add_argument("output",type=Path)
    pa.add_argument("--expected-base-sha256",required=True)
    a=pa.parse_args()
    base=a.base.resolve(); output=a.output.resolve(); pub=a.published.resolve()
    if output.exists() or output.is_relative_to(base) or output.is_relative_to(pub): raise ValueError("new distinct output required")
    bm=base/"PORTABLE-SHA256SUMS.txt"
    if sha(bm)!=a.expected_base_sha256.lower(): raise ValueError("base manifest mismatch")
    if sha(a.sdk_nupkg)!=SDK_SHA: raise ValueError("SDK package digest mismatch")
    rows=list(inventory(bm))
    if len({r for _,r in rows})!=len(rows): raise ValueError("duplicate paths")
    for h,r in rows: verify_file(base,r,h)
    if any((not (pub/r).is_file() or (pub/r).is_symlink() or not (pub/r).resolve().is_relative_to(pub)) for r in FILES): raise ValueError("incomplete published shell")
    output.mkdir()
    rels={r for _,r in rows}
    for _,r in rows:
        target=output/r
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(base/r,target)
    for r in FILES:
        if r in rels: raise ValueError("unexpected shell collision "+r)
        target=output/r
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(pub/r,target)
        rels.add(r)
    with zipfile.ZipFile(a.sdk_nupkg) as z:
        binary_map={"Microsoft.Web.WebView2.Core.dll":"lib_manual/netcoreapp3.0/Microsoft.Web.WebView2.Core.dll",
                    "Microsoft.Web.WebView2.WinForms.dll":"lib_manual/netcoreapp3.0/Microsoft.Web.WebView2.WinForms.dll",
                    "WebView2Loader.dll":"runtimes/win-x64/native/WebView2Loader.dll"}
        for dst,src in binary_map.items():
            if hashlib.sha256(z.read(src)).hexdigest()!=sha(output/dst): raise ValueError("SDK binary differs "+dst)
        for n in ("LICENSE.txt","NOTICE.txt"):
            r="licenses/WebView2-"+n
            target=output/r; target.parent.mkdir(exist_ok=True)
            target.write_bytes(z.read(n)); rels.add(r)
    p=output/"PORTABLE-README.txt"
    p.write_text(portable_readme(),encoding="utf-8",newline="\n")
    pins=output/"RUNTIME-PINS.json"
    d=json.loads(pins.read_text(encoding="utf-8"))
    d["desktop_sdk"]={"id":"Microsoft.Web.WebView2","version":SDK_VERSION,"url":SDK_URL,"sha256":SDK_SHA,"signature":"NuGet author and repository verified","runtime":"Installed Microsoft Edge WebView2 Runtime is required for native window only; browser fallback available; not redistributed","license":"licenses/WebView2-LICENSE.txt","notice":"licenses/WebView2-NOTICE.txt"}
    pins.write_text(json.dumps(d,indent=2)+"\n",encoding="utf-8")
    notices=output/"core/THIRD_PARTY_NOTICES.md"
    with notices.open("a",encoding="utf-8",newline="\n") as f:f.write("\n## Windows desktop shell\n\nMicrosoft WebView2 SDK 1.0.3650.58 managed Core/WinForms and x64 loader DLLs are included unmodified in the private desktop package. Official NuGet artifact SHA-256 is "+SDK_SHA+". Original LICENSE.txt and NOTICE.txt retained at ../licenses/WebView2-LICENSE.txt and ../licenses/WebView2-NOTICE.txt. The separate OS-installed WebView2 Runtime is not redistributed. New project source uses MIT; no public binary release authorization is implied.\n")
    cm=output/"core/SHA256SUMS.txt"
    core_rels=[r for _,r in inventory(cm)]
    manifest(cm,output/"core",core_rels)
    manifest(output/"PORTABLE-SHA256SUMS.txt",output,rels)
    for h,r in inventory(output/"PORTABLE-SHA256SUMS.txt"): verify_file(output,r,h)
    print("ASSEMBLED", len(rels), "entries", sha(output/"PORTABLE-SHA256SUMS.txt"))

if __name__=="__main__": main()
