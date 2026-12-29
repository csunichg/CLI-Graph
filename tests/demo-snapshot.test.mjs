import test from 'node:test';
import assert from 'node:assert/strict';
import {demoSnapshot} from '../ui/demo-snapshot.mjs';
import {receiptFlowView} from '../ui/receipt-flow.mjs';
import {processView} from '../ui/process-view.mjs';

test('demo is deterministic, explicitly synthetic and not a real receipt source',()=>{
 const now=1800000000000,first=demoSnapshot(now),second=demoSnapshot(now);
 assert.deepEqual(first,second);assert.equal(first.mode,'demo');assert.equal(first.evidence_class,'synthetic_demo');
 assert.equal(receiptFlowView(first.task_receipts,{now}).available,false);
 const view=receiptFlowView(first.task_receipts,{now,demo:true});assert.equal(view.confirmed,3);assert.equal(view.unconfirmed,1);assert.equal(view.invalid,0);
 assert.equal(view.attention[0].state,'waiting_approval');
 assert.equal(view.rows.find(x=>x.state==='dispatched').motion,null);
 assert.equal(view.rows.find(x=>x.state==='started').motion,'outbound');
 assert.equal(view.rows.find(x=>x.state==='result_returned').motion,'return');
 assert.equal(receiptFlowView(first.task_receipts,{now:now+6000,demo:true}).rows.some(x=>x.motion),false);
 const real={...first.task_receipts,evidence:'authenticated_local_orchestrator_report'};
 assert.equal(receiptFlowView(real,{now,demo:true}).available,false);
 assert.equal(first.usage_summary.known_token_sum,first.usage_summary.counts.input+first.usage_summary.counts.output);
 assert.equal(first.usage_summary.known_token_sum,first.usage_summary.by_module.reduce((sum,g)=>sum+g.known_token_sum,0));
 assert.equal(first.usage_summary.by_current_workspace.length,2);assert.equal(first.usage_summary.by_task.length,1);assert.equal(first.usage_summary.unattributed_task.records,3);assert.equal(first.task_observation.tasks.length,4);
 assert.equal(first.history_retention.enabled,false);assert.equal(first.monitor_control.supported,false);
 const graph=processView(first.process_streams[0].nodes,first.process_streams[0].edges);assert.equal(graph.rawCount,5);assert.equal(graph.edges.length,1);
 first.process_streams[0].nodes[0].id='changed';assert.notEqual(second.process_streams[0].nodes[0].id,'changed');
});
