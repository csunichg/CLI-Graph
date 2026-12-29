// A single-connection SQLite VFS over bounded, private in-memory snapshots.
// SQLite itself performs WAL recovery. It can write only these buffers, never
// the user's database, WAL, shared-memory or journal files.
#pragma once
#include <sqlite3.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cstring>
#include <map>
#include <memory>
#include <string>
#include <vector>
namespace graph_minimax {
constexpr std::size_t maxImage=64u<<20;
using Bytes=std::vector<unsigned char>;
struct MemoryVfs {
 struct File {sqlite3_file base;MemoryVfs* owner;Bytes* data;};
 sqlite3_vfs vfs{};
 sqlite3_vfs* clockVfs=nullptr;
 Bytes db,wal,journal;
 std::vector<std::unique_ptr<Bytes>> shm;
 bool walPresent=false,journalPresent=false;
 explicit MemoryVfs(Bytes main,Bytes log):db(std::move(main)),wal(std::move(log)),walPresent(!wal.empty()){
  clockVfs=sqlite3_vfs_find(nullptr);
  vfs.iVersion=2;vfs.szOsFile=sizeof(File);vfs.mxPathname=128;vfs.zName="cli-graph-private-memory";vfs.pAppData=this;
  vfs.xOpen=open;vfs.xDelete=remove;vfs.xAccess=access;vfs.xFullPathname=fullPath;
  vfs.xRandomness=randomness;vfs.xSleep=sleep;vfs.xCurrentTime=currentTime;vfs.xCurrentTimeInt64=currentTime64;vfs.xGetLastError=lastError;
  if(sqlite3_vfs_register(&vfs,0)!=SQLITE_OK)throw std::runtime_error("MEMORY_VFS");
 }
 ~MemoryVfs(){sqlite3_vfs_unregister(&vfs);}
 MemoryVfs(const MemoryVfs&)=delete;
 static File* f(sqlite3_file* p){return reinterpret_cast<File*>(p);}
 static MemoryVfs* self(sqlite3_vfs* p){return static_cast<MemoryVfs*>(p->pAppData);}
 static int close(sqlite3_file* p){p->pMethods=nullptr;return SQLITE_OK;}
 static int read(sqlite3_file* p,void* dest,int n,sqlite3_int64 offset){
  if(n<0||offset<0)return SQLITE_IOERR_READ;auto& b=*f(p)->data;auto at=static_cast<std::size_t>(offset);
  std::memset(dest,0,n);if(at>=b.size())return SQLITE_IOERR_SHORT_READ;
  auto count=std::min(static_cast<std::size_t>(n),b.size()-at);std::memcpy(dest,b.data()+at,count);return count==static_cast<std::size_t>(n)?SQLITE_OK:SQLITE_IOERR_SHORT_READ;
 }
 static int write(sqlite3_file* p,const void* src,int n,sqlite3_int64 offset){
  if(n<0||offset<0||static_cast<std::uint64_t>(offset)>maxImage||static_cast<std::uint64_t>(n)>maxImage-static_cast<std::uint64_t>(offset))return SQLITE_FULL;
  auto& b=*f(p)->data;try{auto end=static_cast<std::size_t>(offset)+n;if(end>b.size())b.resize(end);std::memcpy(b.data()+offset,src,n);return SQLITE_OK;}catch(...){return SQLITE_NOMEM;}
 }
 static int truncate(sqlite3_file* p,sqlite3_int64 n){if(n<0||n>static_cast<sqlite3_int64>(maxImage))return SQLITE_FULL;try{f(p)->data->resize(n);return SQLITE_OK;}catch(...){return SQLITE_NOMEM;}}
 static int sync(sqlite3_file*,int){return SQLITE_OK;}
 static int size(sqlite3_file* p,sqlite3_int64* n){*n=f(p)->data->size();return SQLITE_OK;}
 static int lock(sqlite3_file*,int){return SQLITE_OK;}
 static int unlock(sqlite3_file*,int){return SQLITE_OK;}
 static int reserved(sqlite3_file*,int* yes){*yes=0;return SQLITE_OK;}
 static int control(sqlite3_file*,int,void*){return SQLITE_NOTFOUND;}
 static int sector(sqlite3_file*){return 4096;}
 static int device(sqlite3_file*){return 0;}
 static int map(sqlite3_file* p,int region,int length,int extend,void volatile** out){
  *out=nullptr;if(region<0||region>=64||length<=0||length>65536)return SQLITE_IOERR_SHMMAP;
  auto& segments=f(p)->owner->shm;
  if(!extend&&(static_cast<std::size_t>(region)>=segments.size()||!segments[region]))return SQLITE_OK;
  try{if(segments.size()<=static_cast<std::size_t>(region))segments.resize(region+1);
   if(!segments[region])segments[region]=std::make_unique<Bytes>(length,0);
   if(segments[region]->size()!=static_cast<std::size_t>(length))return SQLITE_IOERR_SHMSIZE;
   *out=segments[region]->data();return SQLITE_OK;
  }catch(...){return SQLITE_NOMEM;}
 }
 static int shmLock(sqlite3_file*,int,int,int){return SQLITE_OK;}
 static void barrier(sqlite3_file*){std::atomic_thread_fence(std::memory_order_seq_cst);}
 static int unmap(sqlite3_file*,int){return SQLITE_OK;}
 static inline const sqlite3_io_methods methods={2,close,read,write,truncate,sync,size,lock,unlock,reserved,control,sector,device,map,shmLock,barrier,unmap,nullptr,nullptr};
 static const char* mainName(){return "/snapshot.sqlite";}
 static Bytes* buffer(MemoryVfs* m,const char* name,bool create){
  if(!name)return nullptr;
  if(std::strcmp(name,mainName())==0)return &m->db;
  if(std::strcmp(name,"/snapshot.sqlite-wal")==0){if(create)m->walPresent=true;return m->walPresent?&m->wal:nullptr;}
  if(std::strcmp(name,"/snapshot.sqlite-journal")==0){if(create)m->journalPresent=true;return m->journalPresent?&m->journal:nullptr;}
  return nullptr;
 }
 static int open(sqlite3_vfs* p,const char* name,sqlite3_file* out,int flags,int* actual){
  auto* m=self(p);auto* file=f(out);file->base.pMethods=nullptr;file->owner=m;
  file->data=buffer(m,name,(flags&SQLITE_OPEN_CREATE)!=0);
  if(!file->data)return SQLITE_CANTOPEN;
  if(actual)*actual=flags;file->base.pMethods=&methods;return SQLITE_OK;
 }
 static int remove(sqlite3_vfs* p,const char* name,int){auto* m=self(p);if(!name)return SQLITE_IOERR_DELETE;
  if(std::strcmp(name,"/snapshot.sqlite-wal")==0){m->wal.clear();m->walPresent=false;return SQLITE_OK;}
  if(std::strcmp(name,"/snapshot.sqlite-journal")==0){m->journal.clear();m->journalPresent=false;return SQLITE_OK;}
  return SQLITE_IOERR_DELETE;
 }
 static int access(sqlite3_vfs* p,const char* name,int,int* yes){*yes=buffer(self(p),name,false)!=nullptr;return SQLITE_OK;}
 static int fullPath(sqlite3_vfs*,const char* name,int cap,char* out){if(!name||std::strlen(name)>=static_cast<std::size_t>(cap))return SQLITE_CANTOPEN;std::strcpy(out,name);return SQLITE_OK;}
 static int randomness(sqlite3_vfs* p,int n,char* out){auto* m=self(p);return m->clockVfs->xRandomness(m->clockVfs,n,out);}
 static int sleep(sqlite3_vfs* p,int n){auto* m=self(p);return m->clockVfs->xSleep(m->clockVfs,n);}
 static int currentTime(sqlite3_vfs* p,double* t){auto* m=self(p);return m->clockVfs->xCurrentTime(m->clockVfs,t);}
 static int currentTime64(sqlite3_vfs* p,sqlite3_int64* t){auto* m=self(p);if(m->clockVfs->iVersion>=2&&m->clockVfs->xCurrentTimeInt64)return m->clockVfs->xCurrentTimeInt64(m->clockVfs,t);double d;auto code=currentTime(p,&d);*t=static_cast<sqlite3_int64>(d*86400000);return code;}
 static int lastError(sqlite3_vfs*,int,char*){return 0;}
};
}
