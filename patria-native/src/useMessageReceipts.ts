import {useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {readMessageReceipts,retryMessage} from './cloud';
import type {MessageConnection} from './messageStatus';

export function useMessageReceipts(dayId:string|undefined,enabled:boolean){
 const [snapshot,setSnapshot]=useState<{dayId?:string;data:MessageConnection|null;error:boolean}>({data:null,error:false});
 const [retrying,setRetrying]=useState(false);
 const refresh=useRef<()=>Promise<void>>(async()=>{});
 const retryLock=useRef(false);
 const revision=useRef(0);
 useEffect(()=>{
  if(!enabled||!dayId)return;
  let active=true,busy=false;
  const controller=new AbortController();
  const load=async()=>{
   if(busy||!active)return;
   busy=true;const version=revision.current;
   try{const data=await readMessageReceipts(dayId,controller.signal);if(active&&version===revision.current)setSnapshot({dayId,data,error:false});}
   catch{if(active&&version===revision.current)setSnapshot(old=>({dayId,data:old.dayId===dayId?old.data:null,error:true}));}
   finally{busy=false;}
  };
  refresh.current=load;void load();
  const timer=setInterval(()=>{if(AppState.currentState==='active')void load();},7000);
  const subscription=AppState.addEventListener('change',state=>{if(state==='active')void load();});
  return()=>{active=false;controller.abort();clearInterval(timer);subscription.remove();refresh.current=async()=>{};};
 },[dayId,enabled]);
 const retry=async(jobId:string)=>{
  if(!enabled||retryLock.current)return;
  retryLock.current=true;setRetrying(true);revision.current++;
  try{
   await retryMessage(jobId);
   setSnapshot(old=>({...old,data:old.data?{...old.data,receipts:old.data.receipts.map(r=>r.id===jobId?{...r,status:'queued',error_code:null}:r)}:null}));
  }finally{revision.current++;retryLock.current=false;setRetrying(false);void refresh.current();}
 };
 return {connection:enabled&&snapshot.dayId===dayId?snapshot.data:null,error:enabled&&snapshot.dayId===dayId&&snapshot.error,retrying,retry};
}
