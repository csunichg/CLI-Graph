"""Synthetic non-model DSH format, tests actual append, incomplete line, rewrite."""
import json, os, pathlib, subprocess, tempfile, time
base=pathlib.Path(__file__).resolve().parent.parent
exe=base/'build/dsh-linux-session-adapter'
with tempfile.TemporaryDirectory(prefix='dsh-incremental-',dir=base/'build') as tmp:
 root=pathlib.Path(tmp);dsh=root/'.dsh';folder=dsh/'sessions'/'fixture';folder.mkdir(parents=True)
 file=folder/'session.v4.jsonl';ms=int(time.time()*1000)
 def line(obj):return json.dumps(obj,separators=(',',':'))+'\n'
 # Synthetic structural fixture only: no raw task message.
 header={'type':'session','id':'fixture-session','createdAt':ms,'cwd':'/fixture/workspace'}
 started={'type':'turn/start','time':ms+1,'data':{'turn':1}}
 ended={'type':'turn/end','time':ms+2,'data':{'turn':1,'reason':{'kind':'completed'}}}
 file.write_text(line(header)+line(started))
 env={'PATH':'/usr/bin:/bin','HOME':str(root),'DSH_HOME':str(dsh),'TZ':'UTC','LC_ALL':'C','AI_CLI_GRAPH_SESSION_SALT':'a'*64}
 p=subprocess.Popen([str(exe),'--watch','10'],cwd=base,env=env,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 try:
  first=json.loads(p.stdout.readline());assert [e['kind'] for e in first['task_events']]==['started']
  with file.open('a') as out:out.write(line(ended)[:-1]);out.flush()
  for _ in range(4):snap=json.loads(p.stdout.readline())
  assert all(e['kind']!='completed' for e in snap['task_events']), 'partial last line must not complete task'
  with file.open('a') as out:out.write('\n')
  for _ in range(5):snap=json.loads(p.stdout.readline())
  assert {e['kind'] for e in snap['task_events']}=={'started','completed'}
  assert p.wait(timeout=3)==0
  assert str(root) not in json.dumps(snap) and 'fixture-session' not in json.dumps(snap)
  print(json.dumps({'synthetic_fixture':True,'incremental_complete_line_only':True,'explicit_completion_after_append':True,'raw_identifiers_exported':False,'model_calls':0}))
 finally:
  if p.poll() is None:p.kill();p.wait()
