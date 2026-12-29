"""Independent Codex session adapter public fixtures only; no actual profile or model."""
import ctypes,json,os,pathlib,re,shutil,struct,subprocess,tempfile
base=pathlib.Path(__file__).resolve().parent.parent
exe=base/'build/codex-linux-session-adapter';fix=base/'upstream/agent-speed/spec/fixtures'
with tempfile.TemporaryDirectory(prefix='separate-codex-session-',dir=base/'build') as tmp:
 home=pathlib.Path(tmp)/'home';home.mkdir()
 for src,dst in [('codex','.codex'),('dsh','.dsh'),('kimi','.kimi-code'),('minimax/home/.minimax','.minimax'),('minimax/home/.minimax-work','.minimax-work')]:shutil.copytree(fix/src,home/dst)
 env={'PATH':'/usr/bin:/bin','HOME':str(home),'CODEX_HOME':str(home/'.codex'),'DSH_HOME':str(home/'.dsh'),'TZ':'UTC','LC_ALL':'C','AI_CLI_GRAPH_SESSION_SALT':'1'*64}
 symbols=subprocess.check_output(['nm','-C',str(exe)],text=True)
 assert 'agentspeed::CodexParser::' in symbols
 assert not re.search(r'\b(?:DshParser|KimiParser|ClaudeParser|MinimaxCodeParser|Monitor::|minimax::Source)::?',symbols)
 dependencies=subprocess.check_output(['ldd',str(exe)],text=True)
 assert 'libzstd' in dependencies and 'libcrypto' in dependencies and 'libsqlite' not in dependencies and 'libbrotli' not in dependencies
 # Extra file links and configuration must not be opened.
 (home/'.codex'/'sessions'/'rollout-fixture-link.jsonl').symlink_to(next((home/'.dsh').rglob('*.zstd')))
 lib=ctypes.CDLL(None,use_errno=True);lib.inotify_init1.argtypes=[ctypes.c_int];lib.inotify_add_watch.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_uint32]
 fd=lib.inotify_init1(os.O_NONBLOCK|os.O_CLOEXEC);assert fd>=0
 disabled=[home/'.dsh',home/'.kimi-code',home/'.minimax',home/'.minimax-work',home/'.codex'/'config.toml']
 watches={}
 try:
  for d in disabled:
   for f in [d,*d.rglob('*')]:
    wd=lib.inotify_add_watch(fd,os.fsencode(f),0x21);assert wd>=0;watches[wd]=f
  result=subprocess.run([str(exe),'--watch','2'],cwd=base,env=env,capture_output=True,text=True,timeout=30,check=True)
  assert str(home) not in result.stdout and 'rollout-' not in result.stdout
  samples=[json.loads(x) for x in result.stdout.splitlines() if x];assert len(samples)==2
  assert all(x['enabled_modules']==['codex'] and x['project_identity_scope']=='service_run' for x in samples)
  final=samples[-1]
  assert len(final['usage_observations'])==14,(len(final['usage_observations']),final['usage_truncated'])
  assert len(final['usage_task_bindings'])==0 and len(final['task_events'])==9
  consumed=subprocess.run(['node','--input-type=module','-e',"import {ModularSessionFeed} from './collector/modular-session-feed.mjs';import fs from 'node:fs';const samples=JSON.parse(fs.readFileSync(0,'utf8'));const feed=new ModularSessionFeed(['codex']);for(const s of samples)if(!feed.apply(s))throw Error('rejected');console.log(JSON.stringify({usage:feed.usageSummary,task:feed.taskObservation,health:feed.health}));"],input=json.dumps(samples),cwd=base,capture_output=True,text=True,timeout=10,check=True)
  observed=json.loads(consumed.stdout);assert observed['health']=='ready' and observed['usage']['task_attribution']=='unknown';assert len(observed['task']['tasks'])==5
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
  print(json.dumps({'independent_codex_adapter':True,'binary_bytes':exe.stat().st_size,'other_vendor_parser_symbols':0,'sqlite_brotli_dependencies':False,'disabled_root_and_config_watches':len(watches),'disabled_accesses':len(accesses),'usage_records':len(final['usage_observations']),'task_events':len(final['task_events']),'tasks':len(observed['task']['tasks']),'explicit_task_usage_records':0,'model_calls':0}))
 finally:os.close(fd)
