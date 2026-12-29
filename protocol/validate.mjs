import fs from 'node:fs';
export const schema = JSON.parse(fs.readFileSync(new URL('./event-v1.json', import.meta.url), 'utf8'));
function check(s, v) {
  if (s.oneOf) return s.oneOf.filter(x => check(x,v)).length === 1;
  if ('const' in s && v !== s.const) return false;
  if (s.enum && !s.enum.includes(v)) return false;
  if (s.type === 'null') return v === null;
  if (s.type === 'boolean') return typeof v === 'boolean';
  if (s.type === 'object') {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const keys=Object.keys(v);
    if (s.additionalProperties === false && keys.some(k => !Object.hasOwn(s.properties,k))) return false;
    return s.required.every(k=>Object.hasOwn(v,k)) && keys.every(k=>!Object.hasOwn(s.properties,k)||check(s.properties[k],v[k]));
  }
  if (s.type === 'string') return typeof v === 'string' && (!s.pattern || new RegExp(s.pattern).test(v));
  if (s.type === 'integer') return Number.isSafeInteger(v)&&v>=s.minimum&&v<=s.maximum;
  return true;
}
export function validEvent(e) {
  if (!check(schema,e)) return false;
  if (e.event_id!==e.collector_instance_id+':'+e.sequence) return false;
  if (e.kind === 'process_observed' && ((e.role==='target') !== (e.harness!==null))) return false;
  if(e.kind==='process_observed'&&Object.hasOwn(e,'runtime_role')&&(e.role!=='target'||e.harness!=='codex')) return false;
  if((['cli-graph-linux-modular','cli-graph-windows-modular','cli-graph-macos-modular'].includes(e.source))!==(e.scope==='module-scoped-v1')&&e.source!=='synthetic-p0')return false;
  if(e.source==='cli-graph-macos-modular'&&e.harness!=null&&e.harness!=='codex')return false;
  if(e.harness==='dsh'&&e.scope!=='module-scoped-v1')return false;
  if (e.kind==='process_exited'&&e.evidence.second_missing_sequence!==e.evidence.first_missing_sequence+1) return false;
  if (['snapshot_begin','snapshot_end'].includes(e.kind)&&((e.quality==='complete'&&!e.native_listing_complete)||(e.quality==='unavailable'&&e.native_listing_complete))) return false;
  if ((e.source==='synthetic-p0') !== (e.evidence_class==='synthetic')) return false;
  return true;
}
export function assertEvent(e) { if(!validEvent(e)) throw new Error('INVALID_PROTOCOL_EVENT'); return e; }
export const processKey = (e,p) => JSON.stringify([e.host_id,e.boot_id,p.pid,p.start_time_us]);
export const streamKey = e => JSON.stringify([e.host_id,e.boot_id,e.source,e.evidence_class,e.scope]);
