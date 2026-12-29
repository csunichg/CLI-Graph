// Local, portable first-run settings. Only observation adapter IDs are saved;
// no session consent, history, account data, credentials, or startup actions.
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
const ids=new Set(['codex','dsh','kimi-code','minimax-code']);
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function dir(p,privateMode=false){
 const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!same(fs.realpathSync(p),p)||privateMode&&process.platform!=='win32'&&(s.mode&0o077)!==0)throw Error('UNSAFE_GUIDE_PREFERENCES');
}
function ensure(p){try{fs.mkdirSync(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}}
function docOk(d){return d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).length===3&&d.version===1&&d.completed===true&&Array.isArray(d.selected)&&d.selected.length<=ids.size&&new Set(d.selected).size===d.selected.length&&d.selected.every(id=>ids.has(id));}
export class ConsumerPreferences{
 constructor(root){this.root=path.resolve(root);this.data=path.join(this.root,'data');this.folder=path.join(this.data,'consumer-preferences');this.file=path.join(this.folder,'selection.json');}
 #directories(create=false){dir(this.root);if(create)ensure(this.data);dir(this.data);if(create)ensure(this.folder);dir(this.folder,true);}
 #readExisting(){
  let s;try{s=fs.lstatSync(this.file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>1024||!same(fs.realpathSync(this.file),this.file)||process.platform!=='win32'&&(s.mode&0o077)!==0)throw Error('UNSAFE_GUIDE_PREFERENCES');
  const fd=fs.openSync(this.file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));try{
   const t=fs.fstatSync(fd);if(t.dev!==s.dev||t.ino!==s.ino||t.size!==s.size||t.nlink!==1)throw Error('UNSAFE_GUIDE_PREFERENCES');
   const bytes=Buffer.alloc(1025),n=fs.readSync(fd,bytes,0,bytes.length,0);if(n!==s.size||n>1024)throw Error('UNSAFE_GUIDE_PREFERENCES');
   const d=JSON.parse(bytes.subarray(0,n).toString('utf8'));if(!docOk(d))throw Error('INVALID_GUIDE_PREFERENCES');return d.selected;
  }finally{fs.closeSync(fd);}
 }
 read(){try{this.#directories();}catch(e){if(e.code==='ENOENT')return null;throw e;}return this.#readExisting();}
 save(selected,{onlyIfAbsent=false}={}){
  const doc={version:1,completed:true,selected};if(!docOk(doc))throw Error('INVALID_GUIDE_PREFERENCES');
  this.#directories(true);const lock=path.join(this.folder,'.write-lock');fs.writeFileSync(lock,'',{flag:'wx',mode:0o600});
  const tmp=path.join(this.folder,'.new-'+randomBytes(16).toString('hex'));let owned=false;
  try{this.#directories();if(this.#readExisting()!==null&&onlyIfAbsent)throw Error('PREFERENCES_ALREADY_EXIST');const fd=fs.openSync(tmp,'wx',0o600);owned=true;try{fs.writeFileSync(fd,JSON.stringify(doc)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
   this.#directories();if(this.#readExisting()!==null&&onlyIfAbsent)throw Error('PREFERENCES_ALREADY_EXIST');
   if(onlyIfAbsent){fs.linkSync(tmp,this.file);fs.unlinkSync(tmp);}else fs.renameSync(tmp,this.file);owned=false;
  }finally{if(owned)fs.unlinkSync(tmp);fs.unlinkSync(lock);}
 }
}
