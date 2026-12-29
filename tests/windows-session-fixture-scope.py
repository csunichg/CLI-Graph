""" Windows C# parser on Linux isolated public fixture; not actual Windows OS validation. """
import collections, ctypes, json, os, pathlib, re, shutil, struct, subprocess, tempfile
base=pathlib.Path(__file__).resolve().parent.parent
fix=base/'upstream/agent-speed/spec/fixtures'
with tempfile.TemporaryDirectory(prefix='modular-session-',dir=base/'build') as tmp:
 root=pathlib.Path(tmp); home=root/'home';home.mkdir()
 for src,dst in [(fix/'codex',home/'.codex'),(fix/'dsh',home/'.dsh'),(fix/'kimi',home/'.kimi-code'),(fix/'minimax/home/.minimax',home/'.minimax'),(fix/'minimax/home/.minimax-work',home/'.minimax-work')]:shutil.copytree(src,dst)
 env={'PATH':'/usr/bin:/bin','HOME':str(home),'USER':'graph-fixture','TZ':'UTC','LC_ALL':'C','CODEX_HOME':str(home/'.codex'),'DSH_HOME':str(home/'.dsh'),'KIMI_CODE_HOME':str(home/'.kimi-code'),'MINIMAX_DATA_DIR':str(home/'.minimax'),'AI_CLI_GRAPH_SESSION_SALT':'a'*64}
 lib=ctypes.CDLL(None,use_errno=True);lib.inotify_init1.argtypes=[ctypes.c_int];lib.inotify_add_watch.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_uint32]
 def check(mods,disabled_paths):
  fd=lib.inotify_init1(os.O_NONBLOCK|os.O_CLOEXEC);assert fd>=0
  try:
   watches={}
   for directory in disabled_paths:
    for path in [directory,*directory.rglob('*')]:
     wd=lib.inotify_add_watch(fd,os.fsencode(path),0x21);assert wd>=0,(wd,ctypes.get_errno());watches[wd]=path
   args=[str(base/'build/dotnet-sdk/dotnet'),str(base/'build/modular-windows-session/ModularWindowsSessionProbe.dll'),'--watch','2','--fixture-home',str(home),'--fixture-day-start','1792454400000']+[a for x in mods for a in ['--module',x]]
   proc=subprocess.run(args,cwd=base,env=env,capture_output=True,text=True,timeout=30,check=True)
   out=[json.loads(x) for x in proc.stdout.splitlines() if x.strip()];assert len(out)==2
   counts=collections.Counter()
   for s in out:
    assert set(s)=={'kind','collector_instance_id','sequence','observed_at_ms','state','scope','enabled_modules','observations','usage_truncated','usage_observations','project_identity_scope','task_capable_modules','task_truncated','task_events','usage_task_bindings','project_bindings','session_links'}
    assert s['scope']=='module-scoped-v1' and s['enabled_modules']==sorted(mods)
    for o in s['observations']:
     assert set(o)=={'harness','session_key','phase'} and o['harness'] in mods and re.fullmatch('[a-f0-9]{64}',o['session_key']);counts[o['harness']]+=1
   assert set(counts)==set(mods),dict(counts)
   # Feed real C# producer data through the same JS consumer used by the UI.
   result=subprocess.run(['node','--input-type=module','-e',"import {ModularSessionFeed} from './collector/modular-session-feed.mjs';import fs from 'node:fs';const samples=JSON.parse(fs.readFileSync(0,'utf8'));const feed=new ModularSessionFeed(samples[0].enabled_modules);for(const s of samples)if(!feed.apply(s))throw Error('rejected');console.log(JSON.stringify({usage:feed.usageSummary,task:feed.taskObservation,health:feed.health}));"],input=json.dumps(out),cwd=base,text=True,capture_output=True,timeout=10,check=False)
   assert result.returncode==0,result.stderr
   consumed=json.loads(result.stdout);assert consumed['health']=='ready' and consumed['usage']['state']=='observed_partial'
   final=out[-1]; assert final['usage_truncated'] is False
   assert final['task_capable_modules']==sorted(set(mods)&{'codex','dsh'})
   assert final['task_events'] and all(set(e)=={'harness','session_key','task_key','event_key','kind','occurred_at_ms','source_order'} and e['harness'] in final['task_capable_modules'] and all(re.fullmatch('[a-f0-9]{64}',e[k]) for k in ('session_key','task_key','event_key')) for e in final['task_events'])
   assert all(set(b)=={'harness','session_key','project_key','evidence'} and b['evidence']=='explicit_session_workspace' and re.fullmatch('[a-f0-9]{64}',b['project_key']) for b in final['project_bindings'])
   assert all(set(l)=={'harness','parent_session_key','child_session_key','evidence'} and l['evidence']=='explicit_parent_session_header' for l in final['session_links'])
   task_kinds=collections.Counter((e['harness'],e['kind']) for e in final['task_events'])
   assert task_kinds['codex','started']>0 and task_kinds['codex','completed']>0,task_kinds
   if 'dsh' in mods:assert task_kinds['dsh','started']>0 and task_kinds['dsh','step_started']>0 and task_kinds['dsh','completed']>0,task_kinds

   usage=final['usage_observations'];assert all(set(u)=={'harness','response_key','session_key','model_key','end_ms','input','output','cache_read','cache_write','reasoning'} and u['harness'] in mods and re.fullmatch('[a-f0-9]{64}',u['response_key']) and re.fullmatch('[a-f0-9]{64}',u['session_key']) and (u['model_key'] is None or re.fullmatch('[a-f0-9]{64}',u['model_key'])) for u in usage)
   assert len({(u['harness'],u['response_key']) for u in usage})==len(usage)
   assert all(set(b)=={'harness','response_key','session_key','task_key','evidence'} and b['harness']=='dsh' and b['evidence']=='explicit_response_turn' for b in final['usage_task_bindings'])
   if 'dsh' in mods: assert final['usage_task_bindings']
   else: assert final['usage_task_bindings']==[]
   bound={(b['harness'],b['response_key']) for b in final['usage_task_bindings']}
   assert len(bound)==len(final['usage_task_bindings'])
   bound_sum=sum((u['input'] or 0)+(u['output'] or 0) for u in usage if (u['harness'],u['response_key']) in bound)
   assert sum(g['known_token_sum'] or 0 for g in consumed['usage']['by_task'])==bound_sum
   dsh=[u for u in usage if u['harness']=='dsh']; dsh_total=sum((u['input'] or 0)+(u['output'] or 0) for u in dsh)
   if 'dsh' in mods:
    expected=json.loads((fix/'parser-expected.json').read_text());rr=[r for name,o in expected['files'].items() if name.startswith('dsh/') for r in o['responses']];assert dsh_total==sum(r['input']+r['output'] for r in rr),(dsh_total,rr)
    assert sum(u['cache_read'] or 0 for u in dsh)==sum(r['cachedInput'] for r in rr)
    assert sum(u['cache_write'] or 0 for u in dsh)==sum(r['cacheWriteInput'] for r in rr)
    assert all(u['reasoning'] is None for u in dsh)
   # Kernel-level proof: disabled file and folder IN_OPEN/IN_ACCESS count zero.
   got=[]
   while True:
    try:data=os.read(fd,65536)
    except BlockingIOError:break
    if not data:break
    pos=0
    while pos<len(data):
     wd,mask,cookie,n=struct.unpack_from('iIII',data,pos);pos+=16+n
     if wd in watches and mask&0x21:got.append((wd,mask))
   assert not got, f'disabled public fixture opened: {len(got)} events'
   return {'modules':mods,'observations':dict(counts),'disabled_inotify_watches':len(watches),'disabled_content_accesses':len(got),'usage_records':len(usage),'dsh_input_output_sum':dsh_total,'dsh_explicit_task_binding_records':len(bound),'dsh_explicit_task_tokens':bound_sum,'task_events':len(final['task_events']),'project_bindings':len(final['project_bindings']),'explicit_session_links':len(final['session_links'])}
  finally:os.close(fd)
 reports=[check(['codex'],[home/'.dsh',home/'.kimi-code',home/'.minimax',home/'.minimax-work']),check(['codex','dsh'],[home/'.kimi-code',home/'.minimax',home/'.minimax-work']),check(['codex','dsh','kimi-code','minimax-code'],[])]
 print(json.dumps({'result':'PASS','scope':'Windows C# parser on Linux isolated public upstream session fixtures','reports':reports,'raw_session_ids_exported':False,'model_calls':0}))
