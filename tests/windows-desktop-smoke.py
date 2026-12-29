"""Windows native app acceptance; real packaged EXE, hidden app-specific tests.
No vendor CLI/model request, no real browser or system-runtime edits.
Run from an isolated test portable, not a running user app.
"""
from pathlib import Path
import os,subprocess,sys
app=Path(sys.argv[1]).resolve()/"CLI-Graph.exe"
assert os.name=="nt" and app.is_file()
env=os.environ.copy()
for k in list(env):
    if k.upper().startswith("DOTNET_ROOT"): env.pop(k)
si=subprocess.STARTUPINFO()
si.dwFlags|=subprocess.STARTF_USESHOWWINDOW
si.wShowWindow=0
def run(flag, markers):
    p=subprocess.run([str(app),flag],cwd=app.parent.parent,env=env,
                     stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                     encoding="utf-8",errors="replace",timeout=120,
                     startupinfo=si,creationflags=subprocess.CREATE_NO_WINDOW)
    print(p.stdout,end="")
    assert p.returncode==0,(flag,p.returncode)
    for m in markers:assert m in p.stdout,(flag,m)
    if flag=="--self-test":
        assert p.stdout.count("DESKTOP_STARTUP_NAVIGATION_ID_OK")==2, (flag,"initial and restarted navigation IDs")
run("--self-test-fallback",("DESKTOP_MISSING_RUNTIME_GUIDANCE_AND_WEB_FALLBACK_OK","DESKTOP_SELF_TEST_OK OWNED_CHILD_EXITED"))
run("--self-test-export-block",("DESKTOP_EXPORT_BLOCK_OK","DESKTOP_SELF_TEST_OK OWNED_CHILD_EXITED"))
run("--self-test-export-cancel",("DESKTOP_EXPORT_CANCEL_OK","DESKTOP_SELF_TEST_OK OWNED_CHILD_EXITED"))
run("--self-test",("DESKTOP_WELCOME_AND_LOCAL_GUARD_OK","DESKTOP_EXPLICIT_START_OK",
                   "DESKTOP_NAVIGATION_OK","DESKTOP_TRAY_BACKGROUND_OK",
                   "DESKTOP_NOTIFICATION_GUARD_OK","DESKTOP_SAVE_AS_OK",
                   "DESKTOP_EXPLICIT_CORE_RESTART_OK","DESKTOP_SELF_TEST_OK OWNED_CHILD_EXITED"))
print("PACKAGED_NATIVE_DESKTOP_RELIABILITY_ACCEPTANCE_OK")
