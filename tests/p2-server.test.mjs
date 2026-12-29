import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {startGraphServer,replayProvider,parseDeveloperOptions} from '../graph/server.mjs';
import {SessionFeed} from '../collector/session-feed.mjs';
const key='a'.repeat(64);
const snap=(sequence,observations,other={})=>({kind:'p1_session_snapshot',collector_instance_id:'a',sequence,observed_at_ms:1000+sequence,state:'running',scope:'three-target-harnesses',observations,...other});
const o={harness:'codex',session_key:key,phase:'generating'};
test('session observation is independent and not a process binding',()=>{const s=new SessionFeed();s.apply(snap(1,[o]));const r=s.snapshot();assert.equal(r.nodes[0].kind,'session');assert.equal(r.nodes[0].phase,'generating');assert.equal(r.nodes[0].process_binding,'unknown');assert.equal(r.semantic_delegation,'not_implemented');});
test('missing session observation becomes stale, not exited',()=>{const s=new SessionFeed();s.apply(snap(1,[o]));s.apply(snap(2,[]));assert.equal(s.snapshot().nodes[0].status,'stale');});
test('restart and duplicate snapshots retain pseudonym, not extra node',()=>{const s=new SessionFeed();s.apply(snap(1,[o]));assert.equal(s.apply(snap(1,[o])),false);s.apply(snap(1,[o],{collector_instance_id:'b'}));assert.equal(s.snapshot().nodes.length,1);assert.equal(s.apply(snap(2,[o])),false);});
test('session schema rejects raw ID/path/extra data',()=>{const s=new SessionFeed();assert.throws(()=>s.apply(snap(1,[{...o,raw_id:'private'}])));assert.throws(()=>s.apply(snap(1,[{...o,session_key:'C:/private'}])));assert.throws(()=>s.apply(snap(1,[{...o,harness:'other'}])));});
test('session unavailable and startup states do not claim activity',()=>{const s=new SessionFeed();s.apply(snap(1,[o]));s.apply(snap(2,[o],{state:'starting'}));assert.equal(s.snapshot().nodes[0].status,'stale');s.disconnect();assert.equal(s.snapshot().health,'unavailable');});
test('conflicting duplicate phase is rejected',()=>{const s=new SessionFeed();assert.throws(()=>s.apply(snap(1,[o,{...o,phase:'idle'}])));});
function request(origin,{route='/',headers={},method='GET'}={}){
  return new Promise((resolve,reject)=>{const q=http.request(new URL(route,origin),{method,headers},res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});q.on('error',reject);q.end();});
}
test('loopback-only server, capability and request boundaries',async()=>{
  let up=false,stopped=false;
  const app=await startGraphServer({start(){up=true;},stop(){stopped=true;},snapshot(){return {mode:'fake_only_for_test'};}});
  try{
    assert.equal(up,true);assert.equal(app.server.address().address,'127.0.0.1');
    const root=await request(app.origin);assert.equal(root.status,200);assert.match(root.body,/CLI Graph/);assert.match(root.headers['content-security-policy'],/frame-ancestors 'none'/);
    assert.equal((await request(app.origin,{route:'/app.js'})).status,200);
    assert.equal((await request(app.origin,{route:'/style.css'})).status,200);
    assert.equal((await request(app.origin,{route:'/api/graph'})).status,401);
    assert.equal((await request(app.origin,{route:'/api/graph',headers:{'X-Graph-Token':'0'.repeat(64)}})).status,401);
    const good=await request(app.origin,{route:'/api/graph',headers:{'X-Graph-Token':app.token}});assert.equal(good.status,200);assert.equal(JSON.parse(good.body).mode,'fake_only_for_test');assert.equal(good.headers['access-control-allow-origin'],undefined);
    assert.equal((await request(app.origin,{route:'/api/graph',headers:{'X-Graph-Token':app.token,Origin:'https://evil.invalid'}})).status,403);
    assert.equal((await request(app.origin,{route:'/api/graph',headers:{'X-Graph-Token':app.token,Host:'fake.invalid'}})).status,403);
    assert.equal((await request(app.origin,{route:'/api/graph',headers:{'X-Graph-Token':app.token,'Sec-Fetch-Site':'cross-site'}})).status,403);
    assert.equal((await request(app.origin,{route:'/',headers:{'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'}})).status,200);
    assert.equal((await request(app.origin,{route:'/api/graph',method:'POST',headers:{'X-Graph-Token':app.token}})).status,405);
    assert.equal((await request(app.origin,{route:'/files?path=C:/Users/FixtureUser'})).status,404);
  }finally{await app.stop();}
  assert.equal(stopped,true);
});
test('replay evidence class must be explicitly supplied',async()=>{await assert.rejects(replayProvider('unused'),/EXPLICIT_REPLAY_CLASS_REQUIRED/);});

test('all legacy developer launch defaults are process-only; session opt-in is explicit',()=>{
 for(const platform of ['win32','linux']){
  assert.equal(parseDeveloperOptions([],platform).sessionEnabled,false);
  assert.equal(parseDeveloperOptions(['--open','--no-sessions'],platform).sessionEnabled,false);
  assert.equal(parseDeveloperOptions(['--modular'],platform).sessionEnabled,false);
 }
 assert.equal(parseDeveloperOptions(['--sessions'],'win32').sessionEnabled,true);
 assert.throws(()=>parseDeveloperOptions(['--sessions'],'linux'),/EXPLICIT_LEGACY_WINDOWS_SESSION_ONLY/);
 assert.throws(()=>parseDeveloperOptions(['--sessions','--modular'],'win32'),/EXPLICIT_LEGACY_WINDOWS_SESSION_ONLY/);
 assert.throws(()=>parseDeveloperOptions(['--sessions','--no-sessions'],'win32'),/CONFLICTING_SESSION_SCOPE/);
 assert.throws(()=>parseDeveloperOptions(['--modular','--windows-sessions','--no-sessions'],'win32'),/CONFLICTING_SESSION_SCOPE/);
 assert.equal(parseDeveloperOptions(['--modular','--windows-sessions'],'win32').windowsSessions,true);
 assert.equal(parseDeveloperOptions(['--modular','--linux-sessions'],'linux').linuxSessions,true);
});
