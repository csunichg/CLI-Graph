import test from 'node:test';import assert from 'node:assert/strict';import {makeProblemReport} from '../telemetry/problem-report.mjs';

test('problem report is allowlisted, aggregate-only, previewable and cannot expose identifiers',()=>{
 const secret='SENSITIVE_PATH_KEY_PROMPT',hex='a'.repeat(64),snapshot={
  mode:'live_windows',build_release_tag:'v0.6.0-preview',timestamp_ms:123456789,identity:secret,process_streams:[{health:'ready',nodes:[{id:hex,process:{pid:123,command:secret}}]}],session_feed:{health:'disabled',nodes:[{id:hex,text:secret}]},monitor_control:{paused:true},
  module_catalog:[{id:'codex',enabled:true,status:'builtin',secret},{id:'dsh',enabled:false,status:secret}],consumer:{entries:[{id:'codex',launcher_status:'launcher_found_version_unverified',installed:[{version:secret}]}]},monitor_mode:{mode:'basic',choices:[{id:'codex',state:'available',path:secret}]},
  usage_summary:{state:'observed_partial',known_token_sum:987654321},resource_summary:{state:'observed_partial',rows:[{pid:1234,start_time_us:123456789,cpu_percent:76543,resident_bytes:987654322}]},task_receipts:{state:'enabled',tasks:[{task_key:hex}]},history_retention:{enabled:false},
  diagnostic_log:{entries:[{code:'module_abi_mismatch',level:'error',module_id:'dsh',project_key:hex,task_key:hex,last_ms:123456789,repeat:2,expected_abi:137,actual_abi:127,raw:secret},{code:'module_abi_mismatch',level:'error',module_id:'dsh',last_ms:123456790,repeat:3,expected_abi:137,actual_abi:127},{code:secret,level:'info',last_ms:1,repeat:1}]}
 };
 const report=makeProblemReport(snapshot),json=JSON.stringify(report);
 for(const x of [secret,hex,'123456789','987654321','987654322','76543','"pid"','"project_key"','"task_key"','"last_ms"'])assert.ok(!json.includes(x),x);
 assert.equal(report.release_tag,'v0.6.0-preview');assert.equal(report.platform,'windows');assert.equal(report.observer.paused,true);
 assert.equal(report.modules[1].process_state,null);assert.equal(report.diagnostics.length,1);assert.equal(report.diagnostics[0].count,5);assert.equal(report.diagnostics[0].actual_abi,127);
 assert.equal(report.privacy.automatic_submission,false);assert.equal(makeProblemReport(snapshot,{disconnected:true}).observer.connection,'disconnected');
 assert.throws(()=>makeProblemReport({...snapshot,mode:'demo'}),/DEMO_REPORT_DISABLED/);
});
test('missing/ambiguous metadata stays unknown and malformed release tag is rejected',()=>{
 const r=makeProblemReport({mode:'unknown',build_release_tag:'v0.6.0-preview/secret',module_catalog:[{id:'codex',enabled:true},{id:'codex',enabled:false}]});
 assert.equal(r.release_tag,null);assert.equal(r.platform,null);assert.equal(r.modules[0].process_enabled,null);assert.equal(r.observer.paused,null);assert.equal(r.source,'unavailable');assert.deepEqual(r.diagnostics,[]);
});
