import {emptyState,applyCommand,normalizeBrand,type State,type Command,type Language} from './model';
export type Snapshot={state:State;pending:Command[];version:number;selected:string;language:Language;trackingDayId?:string};
export interface Storage{read():Snapshot|null;write(snapshot:Snapshot):void;}
export interface Remote{read():Promise<{state:State;version:number}|null>;compare(version:number,state:State):Promise<{version:number}|null>;}
export class Engine{
 snapshot:Snapshot;syncing=false;status='local';error='';listeners=new Set<()=>void>();
 constructor(private storage:Storage,private remote?:Remote){this.snapshot=storage.read()||{state:emptyState(),pending:[],version:-1,selected:'',language:'es'};this.snapshot={...this.snapshot,state:normalizeBrand(this.snapshot.state)};}
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return()=>{this.listeners.delete(fn);};};
 emit(){for(const fn of this.listeners)fn();}
 save(next:Snapshot){this.storage.write(next);this.snapshot=next;this.emit();}
 select(id:string){this.save({...this.snapshot,selected:id});}
 language(language:Language){this.save({...this.snapshot,language});}
 dispatch(c:Command){const state=applyCommand(this.snapshot.state,c);this.save({...this.snapshot,state,trackingDayId:c.type==='start'?c.payload.dayId:this.snapshot.trackingDayId,pending:this.remote?[...this.snapshot.pending,c]:[]});if(this.remote)void this.sync();}
 async sync(){if(!this.remote||this.syncing)return;this.syncing=true;this.status='syncing';this.emit();try{
 for(let i=0;i<12;i++){
 const row=await this.remote.read();let state=normalizeBrand(row?.state||emptyState()),version=row?.version??-1;
 const batch=this.snapshot.pending.slice();const discarded:string[]=[];
 for(const command of batch){try{state=applyCommand(state,command);}catch(e){discarded.push(command.id);this.error=(e as Error).message;}}
 if(!batch.length){this.save({...this.snapshot,state,version});this.status='synced';break;}
 const result=await this.remote.compare(version,state);if(!result)continue;
 // Include actions taken while waiting on the server without overwriting them.
 const ids=new Set(batch.map(c=>c.id));const remaining=this.snapshot.pending.filter(c=>!ids.has(c.id));
 for(const command of remaining)state=applyCommand(state,command);
 this.save({...this.snapshot,state,version:result.version,pending:remaining});this.status=remaining.length?'syncing':'synced';if(!remaining.length)break;
 }
 if(this.snapshot.pending.length)this.status='pending';
 }catch(e){this.status='offline';this.error=(e as Error).message;}finally{this.syncing=false;this.emit();}}
}
