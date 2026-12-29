// Memory-only, separate from graph identity/lifecycle and usage accounting.
// The adapter must first validate the same native snapshot. Never infer metrics
// from process presence, wall-clock age, vendor, session or past PID alone.
const safe=x=>Number.isSafeInteger(x)&&x>=0,positive=x=>safe(x)&&x>0;
const key=(pid,start)=>pid+':'+start;
const unknown=()=>({source:'verified_native_process_resources',state:'unknown',rows:[],eligible_by_module:{},observed_at_ms:null,clock:'native_monotonic',cpu_scope:'one_logical_cpu',memory_scope:'resident_working_set_not_unique'});
export class ProcessResourceLedger{
 constructor(){this.instance=null;this.sequence=0;this.baseline=new Map();this.value=unknown();}
 apply(raw,events){
  const end=events.find(e=>e.kind==='snapshot_end');if(!end)return;
  const instance=raw.collector_instance_id,seq=raw.sequence;
  if(instance!==this.instance||seq!==this.sequence+1)this.baseline.clear();
  this.instance=instance;this.sequence=seq;
  if(end.quality==='unavailable'){this.disconnect();return;}
  const accepted=new Map(events.filter(e=>e.kind==='process_observed'&&e.role==='target'&&e.process).map(e=>[key(e.process.pid,e.process.start_time_us),e.harness]));
  const byKey=new Map();for(const row of raw.rows||[]){if(!row||row.role!=='target'||!positive(row.pid)||!positive(row.start_time_us))continue;const k=key(row.pid,row.start_time_us);if(byKey.has(k))byKey.set(k,null);else byKey.set(k,row);}
  const rows=[],next=new Map(),eligible_by_module={};for(const h of accepted.values())eligible_by_module[h]=(eligible_by_module[h]||0)+1;
  for(const [k,harness] of accepted){
   const row=byKey.get(k);if(!row||row.harness!==harness)continue;
   const sample=row.resource_sample;
   if(!sample||typeof sample!=='object'||!safe(sample.clock_ms))continue;
   const cpu=safe(sample.cpu_time_us)?sample.cpu_time_us:null,mem=safe(sample.resident_bytes)?sample.resident_bytes:null,prior=this.baseline.get(k);
   let cpu_percent=null;
   if(cpu!==null&&prior&&prior.harness===harness&&prior.cpu!==null&&cpu>=prior.cpu){
    const dt=sample.clock_ms-prior.clock;
    if(dt>=100&&dt<=5000){const value=(cpu-prior.cpu)/(dt*10);if(Number.isFinite(value)&&value>=0&&value<=1000000)cpu_percent=Math.round(value*10)/10;}
   }
   next.set(k,{clock:sample.clock_ms,cpu,harness});
   rows.push({pid:row.pid,start_time_us:row.start_time_us,harness,cpu_percent,resident_bytes:mem});
  }
  this.baseline=next;
  this.value={...unknown(),state:rows.some(r=>r.cpu_percent!==null||r.resident_bytes!==null)?'observed_partial':'unknown',rows,eligible_by_module,observed_at_ms:positive(raw.observed_at_ms)?raw.observed_at_ms:null};
 }
 disconnect(){this.baseline.clear();if(this.value.state==='observed_partial'||this.value.state==='stale')this.value={...this.value,state:'stale'};else this.value=unknown();}
 snapshot(){return this.value;}
}
