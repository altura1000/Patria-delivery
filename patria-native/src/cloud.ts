import {createClient,processLock} from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import {AppState} from 'react-native';
import type {Remote} from './engine';
import type {State} from './model';
import type {Receipt,MessageConnection} from './messageStatus';
const url=process.env.EXPO_PUBLIC_SUPABASE_URL||'';
const publicKey=process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY||'';
const business=process.env.EXPO_PUBLIC_BUSINESS_ID||'';
export const cloudConfigured=!!(url&&publicKey&&business);
// Supabase sessions can exceed the native SecureStore per-value limit; split into bounded parts.
const secureStorage={async getItem(key:string){const count=Number(await SecureStore.getItemAsync(key+'_count')||0);if(!count)return null;let s='';for(let i=0;i<count;i++){const part=await SecureStore.getItemAsync(key+'_'+i);if(part===null)return null;s+=part;}return s;},async setItem(key:string,value:string){const count=Math.ceil(value.length/1500);for(let i=0;i<count;i++)await SecureStore.setItemAsync(key+'_'+i,value.slice(i*1500,(i+1)*1500),{keychainAccessible:SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY});await SecureStore.setItemAsync(key+'_count',String(count));},async removeItem(key:string){const count=Number(await SecureStore.getItemAsync(key+'_count')||0);for(let i=0;i<count;i++)await SecureStore.deleteItemAsync(key+'_'+i);await SecureStore.deleteItemAsync(key+'_count');}};
export const cloud=cloudConfigured?createClient(url,publicKey,{auth:{storage:secureStorage,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false,lock:processLock}}):null;
if(cloud)AppState.addEventListener('change',state=>{if(state==='active')cloud.auth.startAutoRefresh();else cloud.auth.stopAutoRefresh();});
export function remote():Remote{return {async read(){const {data,error}=await cloud!.from('patria_state').select('payload,version').eq('business_id',business).maybeSingle();if(error)throw error;return data?{state:data.payload as State,version:data.version}:null;},async compare(version,state){const {data,error}=await cloud!.rpc('patria_compare_state',{business,expected_version:version,new_payload:state});if(error)throw error;return data===null?null:{version:data as number};}};}

export async function readMessageReceipts(dayId:string,signal:AbortSignal):Promise<MessageConnection>{
 if(!cloud)throw Error('Cuenta no configurada.');
 const timeout=new AbortController();const timer=setTimeout(()=>timeout.abort(),15000);
 const abort=()=>timeout.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{
  const {data,error}=await cloud.from('patria_messaging_settings').select('enabled').eq('business_id',business).abortSignal(timeout.signal).maybeSingle();
  if(error)throw error;
  const receipts:Receipt[]=[];
  for(let offset=0;;offset+=500){
   const result=await cloud.from('patria_whatsapp_outbox').select('id,client_message_id,status,error_code').eq('business_id',business).eq('day_id',dayId).order('id').range(offset,offset+499).abortSignal(timeout.signal);
   if(result.error)throw result.error;
   receipts.push(...result.data as Receipt[]);if(result.data.length<500)break;
  }
  return {enabled:data?.enabled===true,receipts};
 }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
export async function retryMessage(jobId:string){
 if(!cloud)throw Error('Cuenta no configurada.');
 const {error}=await cloud.rpc('patria_whatsapp_retry',{job_id:jobId});if(error)throw error;
}
