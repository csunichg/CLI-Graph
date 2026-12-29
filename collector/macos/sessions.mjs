// Read a bounded window of local Codex rollouts. Only anonymous metadata crosses
// the worker boundary. No transcript text, command arguments or paths are sent.
import fs from 'node:fs';
import path from 'node:path';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {parentPort,workerData} from 'node:worker_threads';

const lifecycle=new Map([
  ['task_started','started'],['turn_started','started'],['task_complete','completed'],
  ['turn_completed','completed'],['turn_aborted','interrupted'],['task_failed','failed']
]);
const validId=x=>typeof x==='string'&&/^[\w.:-]{1,128}$/.test(x);
const amount=x=>Number.isSafeInteger(x)&&x>=0&&x<=1e12?x:null;
const limit=2*1024*1024;
function directory(p){
  const st=fs.lstatSync(p);
  return st.isDirectory()&&st.uid===process.getuid()&&fs.realpathSync(p)===p;
}
function parse(fd,size,hash){
  const read=(offset,length)=>{
    const buf=Buffer.alloc(length);
    return buf.toString('utf8',0,fs.readSync(fd,buf,0,length,offset));
  };
  const offset=Math.max(0,size-limit);
  const text=read(offset,size-offset);
  const first=offset?read(0,Math.min(size,limit)):text;
  const newline=first.indexOf('\n');if(newline<0||newline>131072)throw Error('INVALID_HEADER');
  const head=JSON.parse(first.slice(0,newline));
  if(head.type!=='session_meta'||!validId(head.payload?.id))throw Error('INVALID_HEADER');
  const session_key=hash('session',head.payload.id);
  const base={harness:'codex',session_key};
  const result={observation:{...base,phase:'unknown'},events:[],usage:[],partial:offset>0};
  if(typeof head.payload.cwd==='string'&&path.isAbsolute(head.payload.cwd))
    result.binding={...base,project_key:hash('project',head.payload.cwd),evidence:'explicit_session_workspace'};
  const lines=text.split('\n');
  if(lines.pop())result.partial=true; // The final record can still be in flight.
  if(offset)lines.shift();
  const seen=new Set();
  for(const line of lines){
    if(!line.includes('"event_msg"'))continue;
    if(line.length>131072){result.partial=true;continue;}
    let rec;
    try{rec=JSON.parse(line);}catch{result.partial=true;continue;}
    const p=rec?.payload,at=Date.parse(rec?.timestamp);
    if(rec?.type!=='event_msg'||!p||!Number.isSafeInteger(at)||at<=0)continue;
    const kind=lifecycle.get(p.type);
    if(kind&&validId(p.turn_id)){
      const task_key=hash('turn',session_key,p.turn_id);
      const event_key=hash('event',task_key,kind,at);
      if(seen.has(event_key))continue;
      seen.add(event_key);
      result.events.push({...base,task_key,event_key,kind,occurred_at_ms:at,source_order:result.events.length+1});
    }
    // The cumulative counter is only a deduplication key. Never sum it.
    if(p.type!=='token_count')continue;
    const last=p.info?.last_token_usage,total=p.info?.total_token_usage;
    if(!last||(amount(last.input_tokens)===null&&amount(last.output_tokens)===null))continue;
    const counter=amount(total?.total_tokens);
    const response_key=hash('usage',session_key,counter??[at,last.input_tokens,last.output_tokens]);
    if(seen.has(response_key))continue;
    seen.add(response_key);
    result.usage.push({...base,response_key,model_key:null,end_ms:at,input:amount(last.input_tokens),
      output:amount(last.output_tokens),cache_read:amount(last.cached_input_tokens),
      cache_write:null,reasoning:amount(last.reasoning_output_tokens)});
  }
  if(result.events.length>2000||result.usage.length>1000)result.partial=true;
  result.events=result.events.slice(-2000);result.usage=result.usage.slice(-1000);
  return result;
}

export function createScanner(home){
  const salt=randomBytes(32),instance=randomUUID();
  const hash=(...parts)=>createHmac('sha256',salt).update(JSON.stringify(parts)).digest('hex');
  let sequence=0,cache=new Map();
  return function scan(now=Date.now()){
    const s={kind:'p1_session_snapshot',scope:'module-scoped-v1',enabled_modules:['codex'],
      collector_instance_id:instance,sequence:++sequence,observed_at_ms:now,state:'no_sources',
      observations:[],task_capable_modules:['codex'],task_events:[],project_bindings:[],session_links:[],
      usage_observations:[],task_truncated:false,usage_truncated:false};
    const next=new Map(),sessions=new Set(),files=[];
    let partial=false;
    const root=path.join(home,'sessions');
    try{
      if(!directory(home)||!directory(root))throw Error('UNSAFE_HOME');
      for(let i=0;i<14;i++){
        const d=new Date(now);d.setDate(d.getDate()-i);
        const dir=path.join(root,String(d.getFullYear()),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0'));
        try{
          if(!directory(dir)){partial=true;continue;}
          const entries=fs.opendirSync(dir);
          try{
            let item,scanned=0;
            while((item=entries.readSync())){
              if(++scanned>512){partial=true;break;}
              if(!item.isFile()||!/^rollout-[\w.:+-]{1,200}\.jsonl$/.test(item.name))continue;
              const file=path.join(dir,item.name),st=fs.lstatSync(file);
              if(st.isFile()&&st.nlink===1&&st.uid===process.getuid())files.push({file,st});
            }
          }finally{entries.closeSync();}
        }catch(e){if(e.code!=='ENOENT')partial=true;}
      }
    }catch(e){if(e.code!=='ENOENT')partial=true;}
    if(files.length>24)partial=true;
    for(const {file,st} of files.sort((a,b)=>b.st.mtimeMs-a.st.mtimeMs).slice(0,24)){
      let fd;
      try{
        fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
        const x=fs.fstatSync(fd);
        if(!x.isFile()||x.ino!==st.ino||x.dev!==st.dev||x.nlink!==1||x.uid!==process.getuid()||fs.realpathSync(file)!==file)throw Error('UNSAFE_FILE');
        const key=[x.dev,x.ino,x.size,x.ctimeMs].join(':');
        const r=cache.get(key)??parse(fd,x.size,hash);
        next.set(key,r);
        if(sessions.has(r.observation.session_key)){partial=true;continue;}
        sessions.add(r.observation.session_key);
        s.observations.push(r.observation);
        if(r.binding)s.project_bindings.push(r.binding);
        s.task_events.push(...r.events);
        s.usage_observations.push(...r.usage);
        partial ||= r.partial;
      }catch{partial=true;}finally{if(fd!==undefined)fs.closeSync(fd);}
    }
    cache=next;
    if(s.observations.length)s.state='running';
    s.task_truncated=partial||s.task_events.length>2000;
    s.usage_truncated=partial||s.usage_observations.length>1000;
    s.task_events=s.task_events.sort((a,b)=>a.occurred_at_ms-b.occurred_at_ms).slice(-2000);
    s.usage_observations=s.usage_observations.sort((a,b)=>a.end_ms-b.end_ms).slice(-1000);
    return s;
  };
}
if(parentPort&&workerData?.codexHome){
  const scan=createScanner(workerData.codexHome);
  const sample=()=>parentPort.postMessage(scan());
  sample();setInterval(sample,5000);
}
