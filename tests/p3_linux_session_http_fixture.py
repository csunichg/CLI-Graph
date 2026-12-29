"""Integrated Linux HTTP session fixture; intentionally uses only copied public upstream fixtures."""
import os,shutil,subprocess,tempfile
from pathlib import Path
base=Path(__file__).resolve().parent.parent;source=base/'upstream/agent-speed/spec/fixtures'
with tempfile.TemporaryDirectory(prefix='p3-session-fixtures-',dir=base/'build') as tmp:
    home=Path(tmp)/'home';home.mkdir()
    for src,dst in [(source/'codex',home/'.codex'),(source/'kimi',home/'.kimi-code'),(source/'minimax/home/.minimax',home/'.minimax'),(source/'minimax/home/.minimax-work',home/'.minimax-work')]:
        shutil.copytree(src,dst)
    env={'PATH':os.environ.get('PATH','/usr/bin:/bin'),'HOME':str(home),'USER':'p3-fixture','TZ':'UTC','LC_ALL':'C','CODEX_HOME':str(home/'.codex'),'KIMI_CODE_HOME':str(home/'.kimi-code'),'MINIMAX_DATA_DIR':str(home/'.minimax'),'XDG_CONFIG_HOME':str(home/'.config'),'XDG_DATA_HOME':str(home/'.local/share'),'XDG_CACHE_HOME':str(home/'.cache')}
    r=subprocess.run([shutil.which('node'),str(base/'tests/p3-linux-session-http-fixture.mjs')],env=env,cwd=base,capture_output=True,text=True,timeout=25,check=True)
    print(r.stdout)
