import fs from 'node:fs';
import path from 'node:path';
import {ConsumerMonitorMode,PausableProvider} from '../pausable-provider.mjs';
import {ConsumerSetup} from '../../modules/consumer-setup.mjs';
import {ConsumerPreferences} from '../../modules/consumer-preferences.mjs';
import {MacProcessLive} from '../modular-macos.mjs';
import {root} from '../feed.mjs';

// Codex is the only contributed prototype adapter. A missing or skipped
// adapter must not prevent opening the independent workbench.
export function macWorkbench({directory=root,home}={}){
  let codexEnabled=true;
  const basicFactory=()=>new MacProcessLive({codexEnabled});
  const provider=new PausableProvider(basicFactory);
  provider.paused=true;
  let consumerSetup;
  const store={
    verifyBuiltin(){
      const file=path.join(root,'collector','macos','sessions.mjs');
      const st=fs.lstatSync(file);
      if(!st.isFile()||st.nlink!==1||fs.realpathSync(file)!==file)throw Error('INVALID_MAC_READER');
    },
    status:()=>({state:'incompatible_platform'})
  };
  const consumerMonitorMode=new ConsumerMonitorMode({
    root:directory,provider,basicFactory,store,codexEnabled,
    onCodexSelection:on=>{codexEnabled=on;},
    sessionFactory:ids=>{
      if(!codexEnabled||ids.length!==1||ids[0]!=='codex')throw Error('INVALID_MAC_SCOPE');
      store.verifyBuiltin();
      return new MacProcessLive({detailed:true,home,codexEnabled});
    },
    started:()=>consumerSetup?.started===true,
    blocked:()=>consumerSetup?.preparing||consumerSetup?.job?.running===true
  });
  consumerSetup=new ConsumerSetup(directory,{
    officialHelpOnly:true,
    preferences:new ConsumerPreferences(directory),
    configureScope:ids=>{if(ids.some(id=>id!=='codex'))throw Error('INVALID_MAC_SCOPE');consumerMonitorMode.configureInitialScope(ids);},
    reopenScope:()=>consumerMonitorMode.reopenGuide(),
    enableModule:id=>{if(id!=='codex')throw Error('INVALID_MAC_SCOPE');consumerMonitorMode.processModuleAdded(id);},
    canRemove:()=>false,
    onStart:()=>{if(provider.paused)provider.resume();}
  });
  consumerSetup.restore();
  return {provider,consumerSetup,consumerMonitorMode};
}
