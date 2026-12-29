// Presentation-only validation of observed-response coverage. Old captures,
// missing or inconsistent fields have no coverage claim, not an implied zero.
const metrics=['input','output','cache_read','cache_write','reasoning'];
const integer=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000;
export function usageCoverage(summary){
 const n=summary?.records,c=summary?.coverage,b=c?.input_output;
 if(!integer(n)||c?.scope!=='observed_response_records'||!b||
    ![b.both_reported,b.one_reported,b.neither_reported].every(integer)||b.both_reported+b.one_reported+b.neither_reported!==n)return null;
 const fields=[];
 for(const id of metrics){const f=c.fields?.[id];if(!f||!integer(f.reported)||!integer(f.unreported)||f.reported+f.unreported!==n)return null;fields.push({id,reported:f.reported,unreported:f.unreported});}
 if(fields[0].reported+fields[1].reported!==b.both_reported*2+b.one_reported||fields[0].reported<b.both_reported||fields[1].reported<b.both_reported)return null;
 return {records:n,both:b.both_reported,one:b.one_reported,neither:b.neither_reported,fields};
}
