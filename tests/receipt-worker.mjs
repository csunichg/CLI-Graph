// Public, no-model, actual child-process IPC task used only for the smoke test.
let pending=null;
process.on('message',m=>{
 if(m?.kind==='dispatch'&&pending===null&&typeof m.id==='string'&&m.values?.length===3){
  pending=m;process.send({kind:'accepted',id:m.id});process.send({kind:'waiting_approval',id:m.id});
 }else if(m?.kind==='approve'&&pending?.id===m.id){
  process.send({kind:'started',id:m.id});
  const result=pending.values.reduce((a,b)=>a+b,0);pending=null;
  process.send({kind:'result',id:m.id,result});
 }else if(m?.kind==='stop')process.disconnect();
});
