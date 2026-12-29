import fs from 'node:fs';
import path from 'node:path';
import {ConsumerMonitorMode,PausableProvider} from '../pausable-provider.mjs';
import {ConsumerSetup} from '../../modules/consumer-setup.mjs';
import {MacProcessLive} from '../modular-macos.mjs';
import {root} from '../feed.mjs';

// Only expose the bundled reader. Never substitute a Linux or Windows DLC.
export function macWorkbench({directory=root,home}={}){
  const basicFactory=()=>new MacProcessLive();
  const provider=new PausableProvider(basicFactory);
  const consumerSetup=new ConsumerSetup(directory);
  consumerSetup.start();
  const store={
    verifyBuiltin(){
      const file=path.join(root,'collector','macos','sessions.mjs');
      const st=fs.lstatSync(file);
      if(!st.isFile()||st.nlink!==1||fs.realpathSync(file)!==file)throw Error('INVALID_MAC_READER');
    },
    status:()=>({state:'incompatible_platform'})
  };
  const consumerMonitorMode=new ConsumerMonitorMode({
    root:directory,provider,basicFactory,store,
    sessionFactory:ids=>{
      if(ids.length!==1||ids[0]!=='codex')throw Error('INVALID_MAC_SCOPE');
      store.verifyBuiltin();
      return new MacProcessLive({detailed:true,home});
    },
    started:()=>consumerSetup.started,
    blocked:()=>consumerSetup.preparing||consumerSetup.job?.running===true
  });
  return {provider,consumerSetup,consumerMonitorMode};
}
