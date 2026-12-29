"""MiniMax independent adapter: public DBs and controlled synthetic WAL only."""
import ctypes,hashlib,json,os,pathlib,re,shutil,sqlite3,struct,subprocess,tempfile,sys,time
base=pathlib.Path(__file__).resolve().parent.parent
exe=base/'build/minimax-code-linux-session-adapter'
if sys.argv[1:]==['--package']:
 pkg=base/'dist/minimax-code-linux-x64-session-preview';m=json.loads((pkg/'manifest.json').read_text())
 assert m['module_id']=='minimax-code' and m['entrypoint']=='bin/minimax-code-linux-session-adapter'
 exe=pkg/m['entrypoint'];assert exe.stat().st_size==m['bytes'] and hashlib.sha256(exe.read_bytes()).hexdigest()==m['sha256']
 expected={'bin/minimax-code-linux-session-adapter','libraries/AgentSpeed-MIT.txt','THIRD_PARTY_NOTICES.md','manifest.json','README.txt','SHA256SUMS.txt'}
 assert {p.relative_to(pkg).as_posix() for p in pkg.rglob('*') if p.is_file()}==expected
 for row in (pkg/'SHA256SUMS.txt').read_text().splitlines():
  digest,name=row.split('  ');assert name in expected and hashlib.sha256((pkg/name).read_bytes()).hexdigest()==digest
elif sys.argv[1:]:raise ValueError('unsupported args')
fix=base/'upstream/agent-speed/spec/fixtures'
lib=ctypes.CDLL(None,use_errno=True);lib.inotify_init1.argtypes=[ctypes.c_int];lib.inotify_add_watch.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_uint32]
def snapshot(home,extra=None):
 env={'PATH':'/usr/bin:/bin','HOME':str(home),'TZ':'UTC','LC_ALL':'C','AI_CLI_GRAPH_SESSION_SALT':'1'*64,**(extra or {})}
 p=subprocess.run([str(exe)],cwd=base,env=env,capture_output=True,text=True,check=True,timeout=20)
 assert str(home) not in p.stdout and 'runtime-state.sqlite' not in p.stdout and 'mvs_s1atlas' not in p.stdout and 'SECRET_FIXTURE' not in p.stdout
 s=json.loads(p.stdout);assert s['enabled_modules']==['minimax-code'];assert s['task_capable_modules']==s['task_events']==s['usage_task_bindings']==s['session_links']==[]
 return s
def filehash(root):
 return {p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob('*') if p.is_file() and not p.is_symlink()}
with tempfile.TemporaryDirectory(prefix='separate-minimax-session-',dir=base/'build') as tmp:
 home=pathlib.Path(tmp)/'home';home.mkdir()
 for src,dst in [('codex','.codex'),('dsh','.dsh'),('kimi','.kimi-code'),('minimax/home/.minimax','.minimax'),('minimax/home/.minimax-work','.minimax-work')]:shutil.copytree(fix/src,home/dst)
 symbols=subprocess.check_output(['nm','-C',str(exe)],text=True)
 assert 'agentspeed::minimax::State::' in symbols and 'agentspeed::minimax::Message::parse' in symbols
 assert not re.search(r'\b(?:CodexParser|DshParser|KimiParser|ClaudeParser|Monitor::|ActionReader::)',symbols)
 deps=subprocess.check_output(['ldd',str(exe)],text=True)
 assert 'libsqlite3' in deps and 'libcrypto' in deps and 'libbrotli' not in deps
 other=next((home/'.codex').rglob('*.jsonl'))
 for label in ['softlink','hardlink']:
  path=home/('.minimax-'+label)/'v2/sqlite/runtime-state.sqlite';path.parent.mkdir(parents=True)
  if label=='softlink':path.symlink_to(other)
  else:os.link(other,path)
 # A valid-looking symlinked profile must not access its target.
 (home/'.minimax-linked').symlink_to(home/'.kimi-code',target_is_directory=True)
 bad=home/'.minimax-a..b'/'v2/sqlite/runtime-state.sqlite';bad.parent.mkdir(parents=True);shutil.copyfile(home/'.minimax/v2/sqlite/runtime-state.sqlite',bad)
 config=home/'.minimax/config.json';config.write_text('SECRET_FIXTURE')
 backup=next((home/'.minimax/v2/sqlite/backups').glob('*.sqlite'))
 # Capture expected hashes before inotify starts, so test harness reads
 # don't contaminate disabled-source proof.
 before=filehash(home)
 fd=lib.inotify_init1(os.O_NONBLOCK|os.O_CLOEXEC);assert fd>=0
 watches={}
 try:
  for d in [home/'.codex',home/'.dsh',home/'.kimi-code',bad,backup,config]:
   for f in [d,*d.rglob('*')]:
    wd=lib.inotify_add_watch(fd,os.fsencode(f),0x21);assert wd>=0;watches[wd]=f
  s=snapshot(home);assert s['state']=='running' and len(s['observations'])==5 and len(s['usage_observations'])==8 and s['usage_truncated']
  total=sum((r['input'] or 0)+(r['output'] or 0) for r in s['usage_observations']);assert total==81737,total
  used=subprocess.run(['node','--input-type=module','-e',"import {ModularSessionFeed} from './collector/modular-session-feed.mjs';import fs from 'node:fs';const f=new ModularSessionFeed(['minimax-code'],{standaloneDlc:true});f.apply(JSON.parse(fs.readFileSync(0,'utf8')));console.log(JSON.stringify({usage:f.usageSummary,task:f.taskObservation,health:f.health}));"],input=json.dumps(s),cwd=base,capture_output=True,text=True,check=True)
  obs=json.loads(used.stdout);assert obs['health']=='ready' and obs['usage']['known_token_sum']==81737 and obs['usage']['task_attribution']=='unknown' and obs['task']['tasks']==[]
  accesses=[]
  while True:
   try:data=os.read(fd,65536)
   except BlockingIOError:break
   if not data:break
   at=0
   while at<len(data):
    wd,mask,cookie,n=struct.unpack_from('iIII',data,at);at+=16+n
    if wd in watches and mask&0x21:accesses.append(str(watches[wd].relative_to(home)))
  assert not accesses,accesses
 finally:os.close(fd)
 assert before==filehash(home),'collector changed source files'
 # Live WAL: base DB starts with a checkpointed public schema. Only committed
 # row in WAL is visible; an open uncommitted transaction must not appear.
 live=pathlib.Path(tmp)/'live';db=live/'.minimax/v2/sqlite/runtime-state.sqlite';db.parent.mkdir(parents=True)
 shutil.copyfile(fix/'minimax/home/.minimax-work/v2/sqlite/runtime-state.sqlite',db)
 c=sqlite3.connect(db)
 try:
  c.execute('PRAGMA journal_mode=WAL');c.execute('PRAGMA wal_autocheckpoint=0')
  now=int(time.time()*1000)
  c.execute("INSERT INTO local_runtime_sessions(session_id,parent_session_id,workspace_dir,extra_data_json,updated_at_ms,record_json) VALUES(?,?,?,?,?,?)",('test-wal',None,'/public/fixture','{}',now,'{}'))
  payload=json.dumps({'usage':{'input_tokens':100,'output_tokens':25,'cache_read':30,'cache_write':5},'text':'SECRET_FIXTURE'})
  c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','test-wal-response','assistant','turn',now,payload))
  c.commit()
  assert pathlib.Path(str(db)+'-wal').stat().st_size>32
  c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','uncommitted','assistant','turn',now+1,payload))
  before=filehash(live);a=snapshot(live);after=filehash(live);assert before==after,'WAL/DB/shm altered'
  assert len(a['usage_observations'])==4, a['usage_observations']
  assert any(r['input']==135 and r['output']==25 for r in a['usage_observations'])
  c.rollback()
  c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','new-committed','assistant','turn',now+2,payload));c.commit()
  before=filehash(live);b=snapshot(live);assert before==filehash(live);assert len(b['usage_observations'])==5
  # Same process, next polling generation observes a fresh committed WAL row.
  env={'PATH':'/usr/bin:/bin','HOME':str(live),'TZ':'UTC','LC_ALL':'C','AI_CLI_GRAPH_SESSION_SALT':'1'*64}
  proc=subprocess.Popen([str(exe),'--watch','5'],cwd=base,env=env,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
  try:
   first=json.loads(proc.stdout.readline());assert len(first['usage_observations'])==5
   c.execute("INSERT INTO local_runtime_message_rows(session_id,msg_id,role,turn_id,created_at_ms,data_json) VALUES(?,?,?,?,?,?)",('test-wal','watch-committed','assistant','turn',now+3,payload));c.commit()
   before=filehash(live);lines,err=proc.communicate(timeout=12);assert proc.returncode==0,err
   final=json.loads(lines.splitlines()[-1]);assert final['sequence']==5 and final['collector_instance_id']==first['collector_instance_id'] and len(final['usage_observations'])==6
   assert before==filehash(live)
  finally:
   if proc.poll() is None:proc.kill();proc.wait()
 finally:c.close()
 print(json.dumps({'independent_minimax_adapter':True,'binary_bytes':exe.stat().st_size,'other_vendor_parser_symbols':0,'disabled_root_config_backup_watches':len(watches),'disabled_accesses':len(accesses),'fixture_usage_records':len(s['usage_observations']),'known_tokens':total,'task_attribution':'unknown','source_unmodified':True,'actual_committed_WAL_visible':True,'same_process_refresh':True,'uncommitted_WAL_not_visible':True,'temporary_disk_copy':False,'model_calls':0}))
