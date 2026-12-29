"""Standalone Kimi public-fixture contract, with disabled-source access watches."""
import ctypes, hashlib, json, os, pathlib, re, shutil, struct, subprocess, tempfile, sys
base=pathlib.Path(__file__).resolve().parent.parent
exe=base/'build/kimi-code-linux-session-adapter'
if sys.argv[1:]==['--package']:
 package=base/'dist/kimi-code-linux-x64-session-preview';manifest=json.loads((package/'manifest.json').read_text())
 assert manifest['module_id']=='kimi-code' and manifest['entrypoint']=='bin/kimi-code-linux-session-adapter'
 exe=package/manifest['entrypoint'];assert exe.stat().st_size==manifest['bytes'] and hashlib.sha256(exe.read_bytes()).hexdigest()==manifest['sha256']
 expected={'bin/kimi-code-linux-session-adapter','libraries/AgentSpeed-MIT.txt','THIRD_PARTY_NOTICES.md','manifest.json','README.txt','SHA256SUMS.txt'}
 assert {p.relative_to(package).as_posix() for p in package.rglob('*') if p.is_file()}==expected
 for row in (package/'SHA256SUMS.txt').read_text().splitlines():
  digest,name=row.split('  ');assert name in expected and hashlib.sha256((package/name).read_bytes()).hexdigest()==digest
elif sys.argv[1:]: raise ValueError('unsupported arguments')
fix=base/'upstream/agent-speed/spec/fixtures'
with tempfile.TemporaryDirectory(prefix='separate-kimi-session-',dir=base/'build') as tmp:
 home=pathlib.Path(tmp)/'home';home.mkdir()
 for src,dst in [('codex','.codex'),('dsh','.dsh'),('kimi','.kimi-code'),('minimax/home/.minimax','.minimax'),('minimax/home/.minimax-work','.minimax-work')]:shutil.copytree(fix/src,home/dst)
 env={'PATH':'/usr/bin:/bin','HOME':str(home),'KIMI_CODE_HOME':str(home/'.kimi-code'),'TZ':'UTC','LC_ALL':'C','AI_CLI_GRAPH_SESSION_SALT':'1'*64}
 symbols=subprocess.check_output(['nm','-C',str(exe)],text=True)
 assert 'agentspeed::KimiParser::' in symbols
 assert not re.search(r'\b(?:CodexParser|DshParser|ClaudeParser|MinimaxCodeParser|Monitor::|minimax::Source)::?',symbols)
 deps=subprocess.check_output(['ldd',str(exe)],text=True)
 assert 'libcrypto' in deps and 'libsqlite' not in deps and 'libbrotli' not in deps
 kimi=home/'.kimi-code'/'sessions';group=next(kimi.iterdir());session=group/'sess-kimi'
 state=session/'state.json';state.write_text('{"cwd":"/should-never-be-read","agents":{"agent-0":{"parentAgentId":"main"}}}')
 other=next((home/'.codex').rglob('*.jsonl'))
 for label in ['softlink','hardlink']:
  target=group/label/'agents'/'main'/'wire.jsonl';target.parent.mkdir(parents=True)
  if label=='softlink':target.symlink_to(other)
  else:os.link(other,target)
 bad=group/'wrong'/'not-agents'/'main'/'wire.jsonl';bad.parent.mkdir(parents=True);shutil.copyfile(session/'agents/main/wire.jsonl',bad)
 config=home/'.kimi-code'/'config.toml';config.write_text('test-only-marker')
 lib=ctypes.CDLL(None,use_errno=True);lib.inotify_init1.argtypes=[ctypes.c_int];lib.inotify_add_watch.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_uint32]
 fd=lib.inotify_init1(os.O_NONBLOCK|os.O_CLOEXEC);assert fd>=0
 watches={}
 try:
  for d in [home/'.codex',home/'.dsh',home/'.minimax',home/'.minimax-work',state,config,bad]:
   for f in [d,*d.rglob('*')]:
    wd=lib.inotify_add_watch(fd,os.fsencode(f),0x21);assert wd>=0;watches[wd]=f
  def read():
   result=subprocess.run([str(exe)],cwd=base,env=env,capture_output=True,text=True,timeout=30,check=True)
   assert str(home) not in result.stdout and 'sess-kimi' not in result.stdout and 'should-never-be-read' not in result.stdout
   s=json.loads(result.stdout);assert s['enabled_modules']==['kimi-code'] and s['state']=='running'
   assert s['task_capable_modules']==s['task_events']==s['usage_task_bindings']==s['session_links']==[]
   return s
  s=read();assert len(s['observations'])==4 and len(s['usage_observations'])==2 and s['usage_truncated']
  assert sum((u['input'] or 0)+(u['output'] or 0) for u in s['usage_observations'])==185
  # A copy is excluded until it is independently disambiguated; deleting the
  # fixture copy never changes real profiles and reveals all clean records.
  shutil.rmtree(group/'sess-kimi-copy')
  clean=read();assert len(clean['observations'])==3 and len(clean['usage_observations'])==5
  consumed=subprocess.run(['node','--input-type=module','-e',"import {ModularSessionFeed} from './collector/modular-session-feed.mjs';import fs from 'node:fs';const s=JSON.parse(fs.readFileSync(0,'utf8'));const f=new ModularSessionFeed(['kimi-code'],{standaloneDlc:true});if(!f.apply(s))throw Error('rejected');console.log(JSON.stringify({usage:f.usageSummary,task:f.taskObservation,health:f.health}));"],input=json.dumps(clean),cwd=base,capture_output=True,text=True,timeout=10,check=False)
  if consumed.returncode: raise RuntimeError(consumed.stderr)
  v=json.loads(consumed.stdout);assert v['health']=='ready' and v['usage']['task_attribution']=='unknown' and len(v['task']['tasks'])==0
  accesses=[]
  while True:
   try:data=os.read(fd,65536)
   except BlockingIOError:break
   if not data:break
   at=0
   while at<len(data):
    wd,mask,cookie,n=struct.unpack_from('iIII',data,at);at+=16+n
    if wd in watches and mask&0x21:accesses.append(wd)
  assert not accesses,len(accesses)
  print(json.dumps({'independent_kimi_adapter':True,'binary_bytes':exe.stat().st_size,'other_vendor_parser_symbols':0,'disabled_roots_metadata_and_wrong_layout_watches':len(watches),'disabled_accesses':len(accesses),'copied_fixture_counted_records':len(s['usage_observations']),'copied_history_partial':s['usage_truncated'],'clean_fixture_usage_records':len(clean['usage_observations']),'clean_fixture_known_tokens':v['usage']['known_token_sum'],'task_attribution':'unknown','model_calls':0}))
 finally:os.close(fd)
