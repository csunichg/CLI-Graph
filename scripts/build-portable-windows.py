"""Assemble an optional Windows x64 portable private candidate from exact
Graph package and official pinned runtime archives. No network or installation.
The official Node executable and notices are retained; npm, npx and Corepack are
intentionally excluded pending their dependency security review. No SDK or user files.
"""
import argparse,hashlib,json,pathlib,stat,zipfile
ROOT=pathlib.Path(__file__).resolve().parent
pins=json.loads((ROOT/'windows-portable-runtime-pins.json').read_text())
NODE_RUNTIME_FILES=frozenset({'node.exe','LICENSE','README.md','CHANGELOG.md'})
NODE_ONLY_MARKER='CLI-GRAPH-NODE-ONLY.txt'
def node_runtime_member(name):
    return name in NODE_RUNTIME_FILES
def digest_file(path,algorithm):
    h=hashlib.new(algorithm)
    with path.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
def namesafe(name):
    q=pathlib.PurePosixPath(name)
    if q.is_absolute() or not q.parts or any(x in ('..','.') or ':' in x or x.endswith((' ','.')) for x in q.parts) or chr(92) in name or '\0' in name:raise ValueError('UNSAFE_ARCHIVE_PATH')
    return q
def verify_manifest(z,label):
    for row in z.read(label+'/SHA256SUMS.txt').decode('utf8').splitlines():
        h,n=row.split('  ');namesafe(n)
        if hashlib.sha256(z.read(label+'/'+n)).hexdigest()!=h:raise ValueError('GRAPH_PACKAGE_MANIFEST_MISMATCH')
def build(graph,graph_sha,rt,out):
    if digest_file(graph,'sha256')!=graph_sha:raise ValueError('UNVERIFIED_GRAPH_PACKAGE')
    for p in pins['archives']:
        f=rt/p['file']
        if digest_file(f,p['algorithm'])!=p['digest']:raise ValueError('RUNTIME_DIGEST_MISMATCH: '+p['id'])
    for n in pins.get('notices',[]):
        if digest_file(rt/n['file'],'sha256')!=n['sha256']:raise ValueError('RUNTIME_NOTICE_DIGEST_MISMATCH')
    if out.exists():raise ValueError('OUTPUT_ALREADY_EXISTS')
    manifest={};folded=set();total=0
    prelude='@echo off\r\nsetlocal\r\ncd /d "%~dp0core"\r\nset "DOTNET_ROOT=%~dp0core\\tools\\dotnet10"\r\nset "DOTNET_ROOT_X64=%DOTNET_ROOT%"\r\nset "PATH=%~dp0core\\tools\\node;%DOTNET_ROOT%;%PATH%"\r\n'
    node='"%~dp0core\\tools\\node\\node.exe"'
    scripts={
        'Start-Portable-Graph.cmd':prelude+node+' graph/windows-core-server.mjs --open %*\r\n',
        'Start-Portable-Easy.cmd':prelude+node+' graph/windows-core-server.mjs --open --consumer %*\r\n',
        'Start-Portable-Tray.cmd':prelude+'start "" "%~dp0core\\build\\windows-tray\\CLI-Graph-Tray.exe" %*\r\n',
        'Start-Portable-Sessions.cmd':prelude+node+' graph/windows-core-server.mjs --open --sessions %*\r\n',
        'Start-Portable-All-Tools.cmd':prelude+node+' graph/windows-core-server.mjs --open --dlc dsh --dlc kimi-code --dlc minimax-code %*\r\n',
        'Start-Portable-All-Sessions.cmd':prelude+node+' graph/windows-core-server.mjs --open --dlc dsh --dlc kimi-code --dlc minimax-code --sessions --session-dlc dsh --session-dlc kimi-code --session-dlc minimax-code %*\r\n',
        'Install-All-DLCs.cmd':prelude+'for %%D in (dsh kimi-code minimax-code) do (\r\n  '+node+' scripts/windows-dlc.mjs install %%D "..\\process-dlc\\%%D-0.1.0.dlc.json"\r\n  if errorlevel 1 exit /b 1\r\n  '+node+' scripts/windows-dlc.mjs install-session %%D "..\\%%D-session"\r\n  if errorlevel 1 exit /b 1\r\n)\r\n',
    }
    readme="""CLI Graph private Windows x64 portable candidate

Extract the whole archive. Start-Portable-Easy.cmd opens the consumer welcome and local tool setup. Start-Portable-Graph.cmd runs the Codex-only
process observer without requiring a system Node or .NET installation.
Start-Portable-Tray.cmd starts the optional native tray.
Start-Portable-Sessions.cmd explicitly enables Codex anonymous session
observation; do not open it if you do not want local sessions observed.
Install-All-DLCs.cmd optionally installs all included process/session DLCs
locally (installed disabled). Then Start-Portable-All-Tools.cmd selects all process DLCs; Start-Portable-All-Sessions.cmd additionally explicitly selects all local session observation. You can also select individually using --dlc dsh
--dlc kimi-code --dlc minimax-code and explicitly --sessions --session-dlc
for optional session collection. No vendor CLI or model is installed/run.
No global PATH change. Existing Node/.NET installations are untouched.
This portable candidate bundles Node itself, not npm/npx/Corepack; the
known vulnerable package-manager dependency closure is not redistributed.
Use each vendor's official CLI installation guide; local observation and
verified local observation modules remain available.
All start scripts set environment variables only for their own child.
Compatible Windows x64 OS and an available local browser are required.
Public release/actual portable device acceptance pending. 
See RUNTIME-PINS.json and runtime licenses/notices under core/tools. New project source uses MIT. Artifact-specific desktop redistribution review and explicit public release authorization remain required.
PORTABLE-SHA256SUMS.txt includes every packaged file other than itself.
"""
    created=False
    try:
        with out.open('xb') as f:
            created=True
            with zipfile.ZipFile(f,'w',zipfile.ZIP_DEFLATED,compresslevel=6,allowZip64=True) as dest:
                def add(n,b):
                    nonlocal total
                    namesafe(n)
                    if n.casefold() in folded:raise ValueError('DUPLICATE_ARCHIVE_PATH')
                    folded.add(n.casefold());total+=len(b)
                    if len(folded)>10000 or total>600*1024*1024:raise ValueError('PORTABLE_ARCHIVE_CAPACITY')
                    manifest[n]=hashlib.sha256(b).hexdigest();dest.writestr(n,b)
                def copy_zip(z,prefix,target,allowed=None,select=None):
                    for i in z.infolist():
                        if i.is_dir():continue
                        if stat.S_ISLNK(i.external_attr>>16) or i.file_size>128*1024*1024:raise ValueError('UNSAFE_ARCHIVE_ENTRY')
                        q=namesafe(i.filename)
                        if allowed and q.parts[0] not in allowed:raise ValueError('UNEXPECTED_GRAPH_ENTRY')
                        if prefix and not i.filename.startswith(prefix):raise ValueError('UNEXPECTED_RUNTIME_PREFIX')
                        name=i.filename[len(prefix):]
                        if prefix and not name:raise ValueError('UNEXPECTED_RUNTIME_PATH')
                        if select is not None and not select(name):continue
                        add(target+'/'+name if target else name,z.read(i))
                with zipfile.ZipFile(graph) as z:
                    for label in ('core','dsh-session','kimi-code-session','minimax-code-session'):verify_manifest(z,label)
                    copy_zip(z,'','',{'core','process-dlc','dsh-session','kimi-code-session','minimax-code-session'})
                for p in pins['archives']:
                    with zipfile.ZipFile(rt/p['file']) as z:copy_zip(z,p['prefix'],p['destination'],select=node_runtime_member if p['id']=='node' else None)
                add('core/tools/node/'+NODE_ONLY_MARKER,b'Node-only portable runtime; use official vendor CLI installation help.\n')
                expected_node={'core/tools/node/'+n for n in NODE_RUNTIME_FILES|{NODE_ONLY_MARKER}}
                if {n for n in manifest if n.startswith('core/tools/node/')}!=expected_node:raise ValueError('UNEXPECTED_NODE_RUNTIME_INVENTORY')
                for n in ['core/tools/node/node.exe','core/tools/node/LICENSE','core/tools/dotnet10/dotnet.exe','core/tools/dotnet10/LICENSE.txt','core/tools/dotnet10/ThirdPartyNotices.txt']:
                    if n not in manifest:raise ValueError('REQUIRED_RUNTIME_INPUT_MISSING')
                if not any(n.startswith('core/tools/dotnet10/shared/Microsoft.WindowsDesktop.App/10.0.16/') for n in manifest):raise ValueError('DESKTOP_RUNTIME_MISSING')
                for n in pins.get('notices',[]):add('core/tools/dotnet10/desktop-licenses/'+n['file'],(rt/n['file']).read_bytes())
                for n,v in scripts.items():add(n,v.encode('ascii'))
                add('PORTABLE-README.txt',readme.encode())
                add('RUNTIME-PINS.json',(json.dumps({**pins,'node_packaged_files':sorted(NODE_RUNTIME_FILES),'package_manager':'not_bundled_security_review_pending'},indent=2)+'\n').encode())
                dest.writestr('PORTABLE-SHA256SUMS.txt',(''.join(h+'  '+n+'\n' for n,h in sorted(manifest.items()))).encode())
    except BaseException:
        if created:out.unlink(missing_ok=True)
        raise
    print(json.dumps({'private_portable_candidate':True,'files':len(manifest)+1,'size_bytes':out.stat().st_size,'sha256':digest_file(out,'sha256'),'uncompressed_bytes':total,'actual_windows_portable_device_verified':False}))
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--graph-zip',required=True,type=pathlib.Path);p.add_argument('--graph-sha256',required=True)
    p.add_argument('--runtime-dir',required=True,type=pathlib.Path);p.add_argument('--output',required=True,type=pathlib.Path)
    a=p.parse_args()
    if len(a.graph_sha256)!=64 or any(c not in '0123456789abcdef' for c in a.graph_sha256):p.error('explicit exact Graph SHA256 required')
    build(a.graph_zip,a.graph_sha256,a.runtime_dir,a.output)
