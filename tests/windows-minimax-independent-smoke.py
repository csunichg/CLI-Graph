"""Actual Windows MiniMax independent adapter: copied public fixtures, synthetic WAL, no model."""
import hashlib,json,os,pathlib,shutil,sqlite3,subprocess,sys,tempfile,time
base=pathlib.Path(__file__).resolve().parent.parent
fix=pathlib.Path(sys.argv[1]).resolve()
dotnet=sys.argv[2]
dll=base/'build/isolated-windows/minimax-code/GraphSession-minimax-code.dll'
assert sys.platform=='win32' and dll.is_file()
def env(home):
 return {**{k:v for k,v in os.environ.items() if k.upper() in {'PATH','SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PATHEXT'}},'USERPROFILE':str(home),'HOME':str(home),'DOTNET_CLI_TELEMETRY_OPTOUT':'1','DOTNET_NOLOGO':'1','DOTNET_CLI_HOME':str(home),'AI_CLI_GRAPH_SESSION_SALT':'1'*64}
def cmd(home,extra=()):return [dotnet,str(dll),'--fixture-home',str(home),*extra]
def snapshot(home):
 p=subprocess.run(cmd(home),cwd=base,env=env(home),capture_output=True,text=True,check=True,timeout=20)
 assert str(home) not in p.stdout and 'runtime-state.sqlite' not in p.stdout and 'SECRET_FIXTURE' not in p.stdout
 s=json.loads(p.stdout);assert s['enabled_modules']==['minimax-code'] and s['task_events']==s['task_capable_modules']==s['session_links']==[]
 return s
def filehash(root):
 result={}
 for p in root.rglob('*'):
  if not p.is_file() or p.is_symlink():continue
  name=p.relative_to(root).as_posix()
  try:result[name]=hashlib.sha256(p.read_bytes()).hexdigest()
  except PermissionError:
   # Windows SQLite locks bytes in its SHM mapping; the collector never opens
   # it. Compare sidecar identity/size/write stamp, and exact DB/WAL bytes.
   assert p.name.endswith('-shm'),name
   st=p.stat();result[name]=(st.st_ino,st.st_size,st.st_mtime_ns)
 return result
with tempfile.TemporaryDirectory(prefix='windows-minimax-smoke-',dir=base/'build') as tmp:
 home=pathlib.Path(tmp)/'home';home.mkdir()
 for src,dst in [('codex','.codex'),('dsh','.dsh'),('kimi','.kimi-code'),('minimax/home/.minimax','.minimax'),('minimax/home/.minimax-work','.minimax-work')]:shutil.copytree(fix/src,home/dst)
 config=home/'.minimax/config.json';config.write_text('SECRET_FIXTURE')
 wrong=home/'.minimax-a..b/v2/sqlite/runtime-state.sqlite';wrong.parent.mkdir(parents=True);shutil.copyfile(home/'.minimax/v2/sqlite/runtime-state.sqlite',wrong)
 hard=home/'.minimax-hardlink/v2/sqlite/runtime-state.sqlite';hard.parent.mkdir(parents=True);os.link(next((home/'.codex').rglob('*.jsonl')),hard)
 before=filehash(home);s=snapshot(home);assert before==filehash(home)
 assert s['state']=='running' and len(s['observations'])==5 and len(s['usage_observations'])==8 and s['usage_truncated']
 total=sum((r['input'] or 0)+(r['output'] or 0) for r in s['usage_observations']);assert total==81737,total
 live=pathlib.Path(tmp)/'live';db=live/'.minimax/v2/sqlite/runtime-state.sqlite';db.parent.mkdir(parents=True)
 shutil.copyfile(fix/'minimax/home/.minimax-work/v2/sqlite/runtime-state.sqlite',db)
 c=sqlite3.connect(db)
 try:
  c.execute('PRAGMA journal_mode=WAL');c.execute('PRAGMA wal_autocheckpoint=0')
  now=int(time.time()*1000)
  c.execute("INSERT INTO local_runtime_sessions(session_id,parent_session_id,workspace_dir,extra_data_json,updated_at_ms,record_json) VALUES(?,?,?,?,?,?)",('test-wal',None,'C:/PublicFixture/test','{}',now,'{}'))
  payload=json.dumps({'usage':{'input_tokens':100,'output_tokens':25,'cache_read':30,'cache_write':5},'text':'SECRET_FIXTURE'})
  c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','test-wal-response','assistant','turn',now,payload));c.commit()
  assert pathlib.Path(str(db)+'-wal').stat().st_size>32
  c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','uncommitted','assistant','turn',now+1,payload))
  before=filehash(live);a=snapshot(live);assert before==filehash(live)
  assert len(a['usage_observations'])==4,a['usage_observations'];assert any(r['input']==135 and r['output']==25 for r in a['usage_observations']);assert a['project_bindings']
  c.rollback();c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','new-committed','assistant','turn',now+2,payload));c.commit()
  before=filehash(live);b=snapshot(live);assert before==filehash(live) and len(b['usage_observations'])==5
  proc=subprocess.Popen(cmd(live,['--watch','5']),cwd=base,env=env(live),text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
  try:
   first=json.loads(proc.stdout.readline());assert len(first['usage_observations'])==5
   c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','watch-committed','assistant','turn',now+3,payload));c.commit()
   before=filehash(live);lines,err=proc.communicate(timeout=15);assert proc.returncode==0,err
   final=json.loads(lines.splitlines()[-1]);assert final['sequence']==5 and final['collector_instance_id']==first['collector_instance_id'] and len(final['usage_observations'])==6
   assert before==filehash(live)
  finally:
   if proc.poll() is None:proc.kill();proc.wait()
  # Copy committed bytes to separate controlled fixture and corrupt WAL header.
  bad=pathlib.Path(tmp)/'bad';bad_db=bad/'.minimax/v2/sqlite/runtime-state.sqlite';bad_db.parent.mkdir(parents=True)
  shutil.copyfile(db,bad_db);w=bytearray(pathlib.Path(str(db)+'-wal').read_bytes());w[24]^=1;pathlib.Path(str(bad_db)+'-wal').write_bytes(w)
  blocked=snapshot(bad);assert blocked['state']=='no_sources' and blocked['usage_truncated'] and not blocked['usage_observations']
 finally:c.close()
 # Nonempty rollback journal is never read or recovered by the adapter.
 journal=pathlib.Path(str(db)+'-journal');journal.write_bytes(b'uncommitted fixture');before=filehash(live);blocked=snapshot(live);assert blocked['state']=='no_sources' and before==filehash(live)
 print(json.dumps({'actual_windows':True,'standalone_minimax':True,'fixture_usage_records':len(s['usage_observations']),'known_tokens':total,'hardlink_excluded':True,'source_unmodified':True,'committed_WAL_visible':True,'uncommitted_WAL_excluded':True,'same_process_refresh':True,'corrupt_WAL_rejected':True,'nonempty_journal_rejected':True,'temporary_disk_copy':False,'model_calls':0}))

