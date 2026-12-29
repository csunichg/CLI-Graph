import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {root} from '../collector/feed.mjs';
import {TaskReceipts} from '../telemetry/task-receipts.mjs';
import {LocalHistory,currentHistory} from '../telemetry/local-history.mjs';
import {checkRelease} from '../modules/release-check.mjs';
import {bundledTag} from '../modules/remote-process-dlc.mjs';
const ui=path.join(root,'ui');
const routes=new Map([['/',['index.html','text/html; charset=utf-8']],['/app.js',['app.js','application/javascript; charset=utf-8']],['/i18n.mjs',['i18n.mjs','application/javascript; charset=utf-8']], ['/locales/en-static.mjs',['locales/en-static.mjs','application/javascript; charset=utf-8']], ['/locales/en-dynamic-graph.mjs',['locales/en-dynamic-graph.mjs','application/javascript; charset=utf-8']], ['/locales/en-dynamic-task.mjs',['locales/en-dynamic-task.mjs','application/javascript; charset=utf-8']], ['/locales/en-dynamic-setup.mjs',['locales/en-dynamic-setup.mjs','application/javascript; charset=utf-8']], ['/locales/en-extra.mjs',['locales/en-extra.mjs','application/javascript; charset=utf-8']], ['/demo-snapshot.mjs',['demo-snapshot.mjs','application/javascript; charset=utf-8']],['/telemetry/usage-snapshot.mjs',['../telemetry/usage-snapshot.mjs','application/javascript; charset=utf-8']],['/telemetry/task-timeline.mjs',['../telemetry/task-timeline.mjs','application/javascript; charset=utf-8']],['/auth-guide.mjs',['auth-guide.mjs','application/javascript; charset=utf-8']],['/receipt-flow.mjs',['receipt-flow.mjs','application/javascript; charset=utf-8']],['/receipt-map.mjs',['receipt-map.mjs','application/javascript; charset=utf-8']],['/attention-view.mjs',['attention-view.mjs','application/javascript; charset=utf-8']],['/usage-coverage.mjs',['usage-coverage.mjs','application/javascript; charset=utf-8']],['/resource-view.mjs',['resource-view.mjs','application/javascript; charset=utf-8']],['/process-view.mjs',['process-view.mjs','application/javascript; charset=utf-8']],['/project-view.mjs',['project-view.mjs','application/javascript; charset=utf-8']],['/task-timeline.mjs',['../telemetry/task-timeline.mjs','application/javascript; charset=utf-8']],['/diagnostic-view.mjs',['../telemetry/diagnostic-view.mjs','application/javascript; charset=utf-8']],['/problem-report.mjs',['../telemetry/problem-report.mjs','application/javascript; charset=utf-8']],['/notification-gate.mjs',['../telemetry/notification-gate.mjs','application/javascript; charset=utf-8']],['/style.css',['style.css','text/css; charset=utf-8']],['/logo.svg',['logo.svg','image/svg+xml']]]);
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
function tokenMatches(value,expected){if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))return false;return timingSafeEqual(Buffer.from(value,'hex'),Buffer.from(expected,'hex'));}
export async function startGraphServer(provider,{port=0,receiptActors=null,onShutdown=null,historyDays=null,historyDirectory=path.join(root,'data'),consumerSetup=null,consumerMonitorMode=null,releaseChecker=checkRelease}={}){
  if(!Number.isInteger(port)||port<0||port>65535)throw new Error('INVALID_PORT');
  const buildReleaseTag=bundledTag();const token=randomBytes(32).toString('hex');const receipts=receiptActors===null?null:new TaskReceipts({enabledActors:receiptActors});const receiptToken=receipts?randomBytes(32).toString('hex'):null;let authority='',origin='';
  let archive=null,archiveError=false,historyTimer=null,releaseChecking=false;
  const closeArchive=()=>{if(historyTimer){clearInterval(historyTimer);historyTimer=null;}archive?.close();archive=null;};
  const historyState=()=>({enabled:archive!==null,requested_days:historyDays,failed:archiveError});
  const remember=()=>{if(!archive)return;try{const snapshot=provider.snapshot();archive.capture(snapshot,receipts?.snapshot({paused:snapshot.monitor_control?.paused===true}));}catch{archiveError=true;closeArchive();}};
  const enableArchive=days=>{if(archive)return false;historyDays=days;archiveError=false;try{archive=new LocalHistory(historyDirectory,days);remember();if(!archive)return false;historyTimer=setInterval(remember,2000);historyTimer.unref();return true;}catch{archiveError=true;closeArchive();return false;}};
  const staticFiles=new Map([...routes].map(([url,[name,type]])=>[url,{body:fs.readFileSync(path.join(ui,name)),type}]));
  const server=http.createServer({requestTimeout:5000,headersTimeout:5000,maxHeaderSize:8192},(req,res)=>{
    const reply=(code,body,type='text/plain; charset=utf-8')=>{res.writeHead(code,{...headers,'Content-Type':type});res.end(body);};
    const topNavigation=req.url==='/'&&req.headers['sec-fetch-mode']==='navigate'&&req.headers['sec-fetch-dest']==='document';
    if(req.headers.host!==authority||(req.headers.origin&&req.headers.origin!==origin)||(!['same-origin','none',undefined].includes(req.headers['sec-fetch-site'])&&!topNavigation))return reply(403,'Forbidden');
    if(req.method==='POST'&&req.url==='/api/release/check'){
      if(req.headers.origin!==origin||!tokenMatches(req.headers['x-graph-token'],token))return reply(403,'Local access required');
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
      if(releaseChecking)return reply(409,'Check already running');
      releaseChecking=true;
      const run=async()=>{try{return reply(200,JSON.stringify(await releaseChecker(buildReleaseTag)),'application/json; charset=utf-8');}catch{return reply(503,'Release check unavailable');}finally{releaseChecking=false;}};
      void run();return;
    }
    if(req.method==='POST'&&(req.url==='/api/monitor/mode'||/^\/api\/monitor\/session-(?:install|download|remove)\/(dsh|kimi-code|minimax-code)$/.test(req.url||''))){
      if(!consumerMonitorMode)return reply(404,'Not found');
      if(req.headers.origin!==origin||!tokenMatches(req.headers['x-graph-token'],token))return reply(403,'Local graph control required');
      if(!consumerSetup?.started)return reply(409,JSON.stringify({error:'MONITOR_NOT_READY'}),'application/json; charset=utf-8');
      const json='application/json; charset=utf-8';
      const failure=e=>{const code=String(e?.message||'');return reply(409,JSON.stringify({error:/^[A-Z][A-Z0-9_]{1,95}$/.test(code)?code:'MONITOR_SCOPE_UNAVAILABLE'}),json);};
      if(req.url!=='/api/monitor/mode'){
       if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
       const route=req.url.split('/'),id=route.at(-1),action=route.at(-2);
       const run=async()=>{try{const result=action==='session-download'?await consumerMonitorMode.download(id):action==='session-remove'?consumerMonitorMode.remove(id):consumerMonitorMode.install(id);return reply(200,JSON.stringify(result),json);}catch(e){return failure(e);}};void run();return;
      }
      const length=req.headers['content-length'];
      if(req.headers['transfer-encoding']||req.headers['content-type']!=='application/json'||typeof length!=='string'||!/^\d{1,3}$/.test(length)||Number(length)<1||Number(length)>512)return reply(400,'Invalid monitor scope payload');
      const chunks=[];let received=0,done=false;
      req.on('data',chunk=>{if(done)return;received+=chunk.length;if(received>512||received>Number(length)){done=true;reply(400,'Invalid monitor scope payload');req.destroy();return;}chunks.push(chunk);});
      req.once('error',()=>{if(!done){done=true;reply(400,'Invalid monitor scope payload');}});
      req.once('end',()=>{if(done)return;done=true;
       let payload;try{if(received!==Number(length))throw Error();payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reply(400,'Invalid monitor scope payload');}
       try{const result=consumerMonitorMode.switch(payload);if(result.changed){closeArchive();historyDays=null;archiveError=false;receipts?.reset();}
        return reply(result.failed?409:200,JSON.stringify({...result,monitor_control:provider.snapshot().monitor_control,history_retention:historyState()}),json);
       }catch(e){return failure(e);}
      });return;
    }
    if(req.method==='POST'&&req.url?.startsWith('/api/consumer/')){
      if(!consumerSetup)return reply(404,'Not found');
      if(req.headers.origin!==origin||!tokenMatches(req.headers['x-graph-token'],token))return reply(403,'Local access required');
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
      const m=req.url.match(/^\/api\/consumer\/(prepare|enable|download-dlc|remove-dlc)\/(codex|dsh|kimi-code|minimax-code)$/),install=req.url.match(/^\/api\/consumer\/install\/([a-f0-9]{64})$/),verify=req.url.match(/^\/api\/consumer\/(verify|open)\/(codex|dsh|kimi-code|minimax-code)\/([0-9A-Za-z.-]{1,84})$/);
      const run=async()=>{
       try{
        let result;
        if(req.url==='/api/consumer/start')result=consumerSetup.start();
        else if(req.url==='/api/consumer/guide/reopen'){result=consumerSetup.reopen();closeArchive();historyDays=null;archiveError=false;receipts?.reset();}
        else if(req.url.startsWith('/api/consumer/guide/')){const choice=req.url.slice('/api/consumer/guide/'.length);if(!/^(?:none|(?:codex|dsh|kimi-code|minimax-code)(?:,(?:codex|dsh|kimi-code|minimax-code)){0,3})$/.test(choice))return reply(400,'Invalid guide selection');result=consumerSetup.startGuided(choice==='none'?[]:choice.split(','));}
        else if(m)result=m[1]==='prepare'?await consumerSetup.prepare(m[2]):m[1]==='download-dlc'?await consumerSetup.downloadModule(m[2]):m[1]==='remove-dlc'?consumerSetup.removeModule(m[2]):consumerSetup.enable(m[2]);
        else if(install)result=consumerSetup.begin(install[1]);
        else if(verify)result=verify[1]==='verify'?consumerSetup.verify(verify[2],verify[3]):consumerSetup.openDirectory(verify[2],verify[3]);
        else return reply(404,'Not found');
        return reply(200,JSON.stringify(result),'application/json; charset=utf-8');
       }catch(e){const code=String(e?.message||'');return reply(409,JSON.stringify({error:/^[A-Z][A-Z0-9_]{1,95}$/.test(code)?code:'SETUP_UNAVAILABLE'}),'application/json; charset=utf-8');}
      };void run();return;
    }
    if(req.method==='POST'&&req.url==='/api/integration/receipt'){
      if(!receipts)return reply(404,'Not found');
      // This is not a browser/UI API; no cross-origin browser ingress.
      if(req.headers.origin||req.headers['sec-fetch-site']||!tokenMatches(req.headers['x-receipt-token'],receiptToken))return reply(401,'Local integration capability required');
      try{const control=provider.snapshot()?.monitor_control;if(control?.running===false||control?.paused===true)return reply(409,'Monitor paused');}catch{return reply(503,'Monitor unavailable');}
      const length=req.headers['content-length'];
      if(req.headers['transfer-encoding']||req.headers['content-type']!=='application/json'||typeof length!=='string'||!/^\d{1,4}$/.test(length)||Number(length)<1||Number(length)>1024)return reply(400,'Invalid receipt payload');
      const chunks=[];let received=0,done=false;
      const finish=(code,body,type)=>{if(!done){done=true;reply(code,body,type);}};
      req.on('data',chunk=>{received+=chunk.length;if(received>1024||received>Number(length)){finish(400,'Invalid receipt payload');req.destroy();return;}chunks.push(chunk);});
      req.once('error',()=>finish(400,'Invalid receipt payload'));
      req.once('end',()=>{
        if(done)return;
        try{
          if(received!==Number(length))return finish(400,'Invalid receipt payload');
          const control=provider.snapshot()?.monitor_control;
          if(control?.running===false||control?.paused===true)return finish(409,'Monitor paused');
          const result=receipts.accept(JSON.parse(Buffer.concat(chunks).toString('utf8')));remember();
          return finish(200,JSON.stringify(result),'application/json; charset=utf-8');
        }catch{return finish(400,'Receipt rejected');}
      });return;
    }
    if(req.method==='POST'&&req.url==='/api/monitor/shutdown'){
      if(typeof onShutdown!=='function')return reply(404,'Not found');
      if(req.headers.origin!==origin||!tokenMatches(req.headers['x-graph-token'],token))return reply(403,'Local graph control required');
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
      res.once('finish',()=>{Promise.resolve(onShutdown()).catch(()=>{});});
      return reply(200,JSON.stringify({stopping:true}),'application/json; charset=utf-8');
    }
    if(req.method==='POST'&&['/api/monitor/pause','/api/monitor/resume'].includes(req.url)){
      if(req.headers.origin!==origin)return reply(403,'Same-origin required');
      if(!tokenMatches(req.headers['x-graph-token'],token))return reply(401,'Local access token required');
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
      if(consumerSetup&&!consumerSetup.started)return reply(409,'Start welcome first');
      const operation=req.url.endsWith('/pause')?'pause':'resume';
      if(typeof provider[operation]!=='function')return reply(409,'Monitor control unavailable');
      try{remember();const changed=provider[operation]();if(changed&&operation==='resume')receipts?.reset();return reply(200,JSON.stringify(provider.snapshot().monitor_control),'application/json; charset=utf-8');}
      catch{return reply(503,'Monitor control failed');}
    }
    if(req.method==='POST'&&(['/api/history/enable/1','/api/history/enable/7','/api/history/enable/30','/api/history/disable'].includes(req.url))){
      if(req.headers.origin!==origin||!tokenMatches(req.headers['x-graph-token'],token))return reply(403,'Local access required');
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
      if(consumerSetup&&!consumerSetup.started)return reply(409,'Start welcome first');
      if(req.url==='/api/history/disable'){closeArchive();historyDays=null;archiveError=false;return reply(200,JSON.stringify(historyState()),'application/json; charset=utf-8');}
      if(consumerMonitorMode&&req.headers['x-monitor-scope-revision']!==String(consumerMonitorMode.revision))return reply(409,'Monitoring scope changed; confirm history retention again');
      if(archive)return reply(409,'Disable history before changing retention');
      const ok=enableArchive(Number(req.url.split('/').at(-1)));return reply(ok?200:503,JSON.stringify(historyState()),'application/json; charset=utf-8');
    }
    if(req.method==='POST'&&req.url==='/api/history/clear'){
      if(req.headers.origin!==origin||!tokenMatches(req.headers['x-graph-token'],token))return reply(403,'Local access required');
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
      if(!archive)return reply(409,'Local history not enabled');
      try{return reply(200,JSON.stringify(archive.clear()),'application/json; charset=utf-8');}catch{archiveError=true;closeArchive();return reply(503,'Local history unavailable');}
    }
    if(req.method==='POST'&&req.url==='/api/diagnostics/clear'){
      if(req.headers.origin!==origin||!tokenMatches(req.headers['x-graph-token'],token))return reply(403,'Local access required');
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reply(400,'No request body expected');
      try{if(typeof provider.clearDiagnostics!=='function'||!provider.snapshot()?.diagnostic_log?.clear_supported)return reply(409,'Diagnostic clear unavailable');return reply(200,JSON.stringify(provider.clearDiagnostics()),'application/json; charset=utf-8');}catch{return reply(503,'Diagnostic clear failed');}
    }
    if(req.method==='POST'&&req.url==='/api/projects/alias'){
      if(req.headers.origin!==origin)return reply(403,'Same-origin required');
      if(!tokenMatches(req.headers['x-graph-token'],token))return reply(401,'Local access token required');
      if(typeof provider.updateProjectAlias!=='function')return reply(409,'Workspace aliases unavailable');
      const length=req.headers['content-length'];
      if(req.headers['transfer-encoding']||req.headers['content-type']!=='application/json'||typeof length!=='string'||!/^\d{1,4}$/.test(length)||Number(length)<1||Number(length)>1024)return reply(400,'Invalid alias payload');
      let chunks=[],received=0,done=false;
      const finish=(code,body,type)=>{if(done)return;done=true;reply(code,body,type);};
      req.on('data',chunk=>{received+=chunk.length;if(received>1024||received>Number(length)){finish(400,'Invalid alias payload');req.destroy();return;}chunks.push(chunk);});
      req.once('error',()=>{finish(400,'Invalid alias payload');});
      req.once('end',()=>{
        if(done)return;
        try{
          if(received!==Number(length))throw Error();
          const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||!Object.hasOwn(body,'project_key')||!Object.hasOwn(body,'alias'))throw Error();
          const result=provider.updateProjectAlias(body.project_key,body.alias);
          return finish(200,JSON.stringify(result),'application/json; charset=utf-8');
        }catch{return finish(400,'Workspace alias was not saved');}
      });
      return;
    }
    if(req.method!=='GET')return reply(405,'Only GET is supported for this route');
    if(req.url==='/api/monitor/state'){
      if(!tokenMatches(req.headers['x-graph-token'],token))return reply(401,'Local access token required');
      try{const state=provider.snapshot().monitor_control;if(!state)return reply(409,'Monitor control unavailable');return reply(200,JSON.stringify(state),'application/json; charset=utf-8');}
      catch{return reply(503,'Monitor unavailable');}
    }
    if(req.url==='/api/history'){
      if(!tokenMatches(req.headers['x-graph-token'],token))return reply(401,'Local access token required');
      try{
        if(archive)return reply(200,JSON.stringify(archive.view()),'application/json; charset=utf-8');
        if(archiveError)return reply(503,'Local history unavailable');
        const snapshot=provider.snapshot();
        return reply(200,JSON.stringify(currentHistory(snapshot,receipts?.snapshot({paused:snapshot.monitor_control?.paused===true}))),'application/json; charset=utf-8');
      }catch{if(archive){archiveError=true;closeArchive();}return reply(503,'Local history unavailable');}
    }
    if(req.url==='/api/graph'){
      if(!tokenMatches(req.headers['x-graph-token'],token))return reply(401,'Local access token required');
      try{const snapshot=provider.snapshot();return reply(200,JSON.stringify({...snapshot,build_release_tag:buildReleaseTag,...(consumerSetup?{consumer:consumerSetup.snapshot()}:{}),...(consumerMonitorMode?{monitor_mode:consumerMonitorMode.snapshot()}:{}),history_retention:historyState(),task_receipts:receipts?receipts.snapshot({paused:snapshot.monitor_control?.paused===true}):{state:'disabled'}}),'application/json; charset=utf-8');}
      catch{return reply(503,'Graph unavailable');}
    }
    const file=staticFiles.get(req.url);if(!file)return reply(404,'Not found');
    return reply(200,file.body,file.type);
  });
  server.maxHeadersCount=30;server.maxConnections=32;server.keepAliveTimeout=3000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  const addr=server.address();authority='127.0.0.1:'+addr.port;origin='http://'+authority;
  let stopped=false;
  const stop=async()=>{if(stopped)return;stopped=true;remember();closeArchive();provider.stop();await new Promise(r=>{server.close(r);server.closeAllConnections();});};
  try{provider.start();}catch(e){await stop();throw e;}
  if(historyDays!==null)enableArchive(historyDays);
  return {url:origin+'/#'+token,origin,token,receiptToken,stop,server};
}
