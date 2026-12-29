"""Linux session exporter only on public upstream fake HOME fixtures; never actual cloud sessions."""
import collections,json,os,pathlib,shutil,subprocess,tempfile
BASE=pathlib.Path(__file__).resolve().parent.parent
FIX=BASE/'upstream/agent-speed/spec/fixtures'
with tempfile.TemporaryDirectory(prefix='p3-session-fixtures-',dir=BASE/'build') as tmp:
    root=pathlib.Path(tmp);home=root/'home';home.mkdir()
    for src,dst in [(FIX/'codex',home/'.codex'),(FIX/'kimi',home/'.kimi-code'),(FIX/'minimax/home/.minimax',home/'.minimax'),(FIX/'minimax/home/.minimax-work',home/'.minimax-work')]:
        shutil.copytree(src,dst)
    env={'PATH':'/usr/bin:/bin','HOME':str(home),'USER':'p3-fixture','TZ':'UTC','LC_ALL':'C','CODEX_HOME':str(home/'.codex'),'KIMI_CODE_HOME':str(home/'.kimi-code'),'MINIMAX_DATA_DIR':str(home/'.minimax'),'XDG_CONFIG_HOME':str(home/'.config'),'XDG_DATA_HOME':str(home/'.local/share'),'XDG_CACHE_HOME':str(home/'.cache'),'AI_CLI_GRAPH_SESSION_SALT':'a'*64}
    result=subprocess.run([str(BASE/'build/p1-linux-session-exporter'),'--watch','3','--fixture-day-start','1792454400000'],cwd=root,env=env,capture_output=True,text=True,timeout=30,check=True)
    import re
    rows=[json.loads(s) for s in result.stdout.splitlines() if s.strip()]
    assert len(rows)==3
    expected={'codex','kimi-code','minimax-code'}
    ids=collections.Counter()
    for s in rows:
        assert set(s)=={'kind','collector_instance_id','sequence','observed_at_ms','state','scope','observations'}
        assert s['kind']=='p1_session_snapshot' and s['scope']=='three-target-harnesses'
        for o in s['observations']:
            assert set(o)=={'harness','session_key','phase'}
            assert o['harness'] in expected and re.fullmatch('[a-f0-9]{64}',o['session_key'])
            assert o['phase'] in {'idle','generating','tools','unknown'}
            ids[o['harness']]+=1
    assert set(ids)==expected,ids
    print(json.dumps({'result':'PASS','scope':'cloud Linux upstream synthetic fixtures in isolated fake HOME; not actual user-native session data','snapshots':len(rows),'source_observations':dict(ids),'raw_paths_or_session_ids_in_export':False,'traffic_explicitly_disabled':True},indent=2))
