import test from 'node:test';import assert from 'node:assert/strict';import {confirmedDescendants,collapseProcessSubtrees,processOverview} from '../ui/process-view.mjs';
const nodes=[{id:'a',harness:'codex',status:'observed'},{id:'b',harness:'codex',status:'observed'},{id:'c',harness:'dsh',status:'observed'},{id:'d',harness:'dsh',status:'stale'},{id:'e',harness:'kimi-code',status:'observed'}];
const edge=(from,to,extra={})=>({id:from+'>'+to,from,to,kind:'process_ancestry',confidence:'confirmed',status:'observed',...extra});
test('collapse follows explicit single-parent ancestry without synthesizing replacement edges',()=>{
 const edges=[edge('a','b'),edge('b','c'),edge('a','d',{status:'stale'}),edge('c','e',{confidence:'unconfirmed'})];
 assert.deepEqual([...confirmedDescendants(nodes,edges,'a')].sort(),['b','c']);
 const v=collapseProcessSubtrees(nodes,edges,new Set(['a']));assert.deepEqual(v.nodes.map(n=>n.id),['a','d','e']);assert.deepEqual(v.edges.map(e=>e.id),['a>d']);assert.equal(v.counts.get('a'),2);assert.equal(v.hidden.size,2);
 const restored=collapseProcessSubtrees(nodes,edges,new Set());assert.deepEqual(restored.nodes,nodes);assert.deepEqual(restored.edges,edges);
});
test('ambiguous multi-parent child and cycles are not hidden',()=>{
 const e=[edge('a','b'),edge('d','b'),edge('b','c')];assert.equal(confirmedDescendants(nodes,e,'a').size,0);assert.equal(confirmedDescendants(nodes,[edge('a','b'),edge('b','a')],'a').size,0);
 const v=collapseProcessSubtrees(nodes,[edge('a','b'),edge('b','c')],new Set(['a','b']));assert.deepEqual(v.nodes.map(n=>n.id),['a','d','e']);assert.equal(v.hidden.size,2);
});
test('tool groups count cards and states only, including >350 matching cards',()=>{
 const many=Array.from({length:400},(_,i)=>({id:String(i),harness:i<380?'codex':'dsh',status:i%2?'observed':'stale'}));assert.deepEqual(processOverview(many),[{harness:'codex',count:380,observed:190,other:190},{harness:'dsh',count:20,observed:10,other:10}]);
});
