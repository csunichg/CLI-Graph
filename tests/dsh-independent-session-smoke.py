"""Independent DSH session adapter: public fixture only, no actual CLI/model."""
import ctypes, hashlib, json, os, pathlib, re, shutil, struct, subprocess, tempfile, sys
base=pathlib.Path(__file__).resolve().parent.parent
exe=base/'build/dsh-linux-session-adapter'
if sys.argv[1:]==['--package']:
 package=base/'dist/dsh-linux-x64-session-preview'
 manifest=json.loads((package/'manifest.json').read_text())
 assert manifest['module_id']=='dsh' and manifest['entrypoint']=='bin/dsh-linux-session-adapter'
 exe=package/manifest['entrypoint']
 assert exe.is_file() and not exe.is_symlink() and exe.stat().st_size==manifest['bytes'] and hashlib.sha256(exe.read_bytes()).hexdigest()==manifest['sha256']
 expected={'bin/dsh-linux-session-adapter','libraries/AgentSpeed-MIT.txt','THIRD_PARTY_NOTICES.md','manifest.json','README.txt','SHA256SUMS.txt'}
 assert {p.relative_to(package).as_posix() for p in package.rglob('*') if p.is_file()}==expected
 for l in (package/'SHA256SUMS.txt').read_text().splitlines():
  digest,name=l.split('  ');assert name in expected and hashlib.sha256((package/name).read_bytes()).hexdigest()==digest
elif sys.argv[1:]:raise ValueError('unsupported arguments')
fix=base/'upstream/agent-speed/spec/fixtures'
with tempfile.TemporaryDirectory(prefix='separate-dsh-session-',dir=base/'build') as tmp:
 home=pathlib.Path(tmp)/'home';home.mkdir()
 for src,dst in [('codex','.codex'),('dsh','.dsh'),('kimi','.kimi-code'),('minimax/home/.minimax','.minimax'),('minimax/home/.minimax-work','.minimax-work')]:shutil.copytree(fix/src,home/dst)
 env={'PATH':'/usr/bin:/bin','HOME':str(home),'DSH_HOME':str(home/'.dsh'),'CODEX_HOME':str(home/'.codex'),'KIMI_CODE_HOME':str(home/'.kimi-code'),'MINIMAX_DATA_DIR':str(home/'.minimax'),'TZ':'UTC','LC_ALL':'C','AI_CLI_GRAPH_SESSION_SALT':'1'*64}
 symbols=subprocess.check_output(['nm','-C',str(exe)],text=True)
 assert 'agentspeed::DshParser::' in symbols
 # The linker does not include other providers or the all-source monitor.
 assert not re.search(r'\b(?:CodexParser|KimiParser|ClaudeParser|MinimaxCodeParser|Monitor::|minimax::Source)::?',symbols)
 dependencies=subprocess.check_output(['ldd',str(exe)],text=True)
 assert 'libzstd' in dependencies and 'libcrypto' in dependencies and 'libsqlite' not in dependencies and 'libbrotli' not in dependencies
 # An attempted symlink to a disabled fixture must also remain unread.
 (home/'.dsh'/'sessions'/'session.v9.jsonl.zstd').symlink_to(next((home/'.codex').rglob('*.jsonl')))
 lib=ctypes.CDLL(None,use_errno=True);lib.inotify_init1.argtypes=[ctypes.c_int];lib.inotify_add_watch.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_uint32]
 fd=lib.inotify_init1(os.O_NONBLOCK|os.O_CLOEXEC);assert fd>=0
 disabled=[home/'.codex',home/'.kimi-code',home/'.minimax',home/'.minimax-work']
 watches={}
 try:
  for d in disabled:
   for f in [d,*d.rglob('*')]:
    wd=lib.inotify_add_watch(fd,os.fsencode(f),0x21);assert wd>=0;watches[wd]=f
  result=subprocess.run([str(exe),'--watch','2'],cwd=base,env=env,capture_output=True,text=True,timeout=30,check=True)
  assert str(home) not in result.stdout and 'session-dsh-main' not in result.stdout and 'node_modules' not in result.stdout
  samples=[json.loads(x) for x in result.stdout.splitlines() if x];assert len(samples)==2
  assert all(x['enabled_modules']==['dsh'] and x['project_identity_scope']=='service_run' for x in samples)
  final=samples[-1]
  assert len(final['usage_observations'])==3
  total=sum((u['input'] or 0)+(u['output'] or 0) for u in final['usage_observations']);assert total==23840,total
  assert len(final['usage_task_bindings'])==3 and len(final['task_events'])==6
  consumed=subprocess.run(['node','--input-type=module','-e',"import {ModularSessionFeed} from './collector/modular-session-feed.mjs';import fs from 'node:fs';const samples=JSON.parse(fs.readFileSync(0,'utf8'));const feed=new ModularSessionFeed(['dsh'],{standaloneDlc:true});for(const s of samples)if(!feed.apply(s))throw Error('rejected');console.log(JSON.stringify({usage:feed.usageSummary,task:feed.taskObservation,health:feed.health}));"],input=json.dumps(samples),cwd=base,capture_output=True,text=True,timeout=10,check=True)
  observed=json.loads(consumed.stdout);assert observed['health']=='ready' and observed['usage']['known_token_sum']==23840 and observed['usage']['task_attribution']=='explicit_partial';assert len(observed['task']['tasks'])==2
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
  print(json.dumps({'independent_adapter':True,'binary_bytes':exe.stat().st_size,'other_vendor_parser_symbols':0,'sqlite_brotli_dependencies':False,'disabled_root_watches':len(watches),'disabled_root_accesses':len(accesses),'usage_records':len(final['usage_observations']),'explicit_task_usage_records':len(final['usage_task_bindings']),'tokens':total,'task_events':len(final['task_events']),'tasks':len(observed['task']['tasks']),'model_calls':0}))
 finally:os.close(fd)
