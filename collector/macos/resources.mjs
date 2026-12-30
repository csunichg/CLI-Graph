// Native samples are per second. Keep a short in-memory window per collector run.
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const MiB=1024**2;
export class ResourceWindow {
  reset(){this.history=[];this.latest=null;}
  constructor(){this.reset();}
  snapshot(now=Date.now()){
    return this.latest&&now>=this.latest.at&&now-this.latest.at<4000?this.latest:null;
  }
  add(raw,targets,now=Date.now()){
    if(!raw||!Array.isArray(raw.processes)){this.reset();return;}
    const last=this.history.at(-1);
    if(last&&(now<=last.at||now-last.at>3000))this.reset();
    const cpu=nonnegative(raw.cpu)!==null&&raw.cpu<=100?raw.cpu:null;
    const memory=[1,2,4].includes(raw.memory)?raw.memory:null;
    const thermal=[0,1,2,3].includes(raw.thermal)?raw.thermal:null;
    const out=nonnegative(raw.out);
    this.history.push({at:now,cpu,out});
    while(this.history.length>31||now-this.history[0].at>31000)this.history.shift();
    const first=this.history[0],seconds=Math.round((now-first.at)/1000);
    const swapped=seconds&&first.out!==null&&out!==null&&out>=first.out?out-first.out:null;
    const recent=this.history.slice(-10).map(s=>s.cpu);
    const cpuBusy=recent.length===10&&recent.every(x=>x!==null)&&recent.reduce((a,b)=>a+b,0)>=850;
    const paging=seconds>=10&&swapped!==null&&swapped>=seconds*8*MiB;
    const seen=new Set(),processes=[];
    for(const entry of raw.processes){
      if(!Array.isArray(entry))continue;
      const [pid,rss,usage]=entry;
      if(!targets.has(pid)||seen.has(pid)||nonnegative(rss)===null)continue;
      seen.add(pid);
      processes.push({pid,rss,cpu:Number.isFinite(usage)&&usage>=0?Math.round(usage*10)/10:null});
    }
    processes.sort((a,b)=>b.rss-a.rss);
    const rss=processes.length?processes.reduce((sum,p)=>sum+p.rss,0):null;
    const ram=nonnegative(raw.ram)||null;
    const large=ram&&rss&&rss>=ram*0.25;
    const level=thermal===3||memory===4?'critical':thermal>=2||memory===2||cpuBusy||paging?'high':
      memory===null||thermal===null||cpu===null?'partial':'normal';
    const advice=[],steps=[];
    if(thermal>=2){
      advice.push('系统热压力较高。让长时间编译先结束，暂停新批次，等热状态回落再恢复并发。');
      steps.push('先列出最小验证计划，等我确认后再执行编译或长测试。');
    }
    if(memory>=2||paging){
      advice.push((memory>=2?'系统报告内存压力。':'近期换出较快。')+'在「活动监视器 → 内存」按内存排序，先保存工作，再关闭不用的模拟器或预览服务。');
      steps.push('一次只处理一个模块，限制日志输出，只读取必要片段，复用已有服务。');
    }
    if(cpuBusy){
      advice.push('最近 10 次采样整机 CPU 平均达到 85%。先检查重复构建和测试进程，将并行任务降为一个。');
      steps.push('构建与测试串行执行，优先使用增量构建和受改动影响的测试。');
    }
    if(large)advice.push('可见 Codex 进程的常驻内存合计较高。对照下方 PID 检查闲置会话，共享页可能重复计算。');
    if(!advice.length)advice.push(level==='partial'?'部分读数不可用，可在「活动监视器 → 内存」核对压力图。暂不建议仅凭已用内存调整并发。':'当前无需主动释放内存。继续观察，避免重复启动同一项目的构建服务。');
    if(!steps.length)steps.push('先定位改动范围，按需读取文件，复用已有环境，避免重复构建。');
    const prompt=['请在不改变任务目标和验收标准的前提下节省本机资源。',...steps,
      '同一命令连续两次失败时先分析原因。不要擅自结束其他进程、删除缓存或修改系统设置。最后列出已验证和仍需验证的项目。'].join('\n');
    this.latest={at:now,level,cpu,ram,memory,thermal,swap:nonnegative(raw.swap),swapped,seconds,
      trend:this.history.map(s=>s.cpu),rss,observed:processes.length,targets:targets.size,processes:processes.slice(0,8),advice,prompt};
  }
}
