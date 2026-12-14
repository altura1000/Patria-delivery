import {translate} from './i18n';
import type {Language} from './model';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {cloud,cloudConfigured} from './cloud';

const TASK='patria-delivery-location-v1';
const KEY='patria_tracking_target';
const business=process.env.EXPO_PUBLIC_BUSINESS_ID||'';
const viewer=process.env.EXPO_PUBLIC_TRACKING_VIEWER_URL||'';
export const trackingConfigured=cloudConfigured && /^https:\/\//.test(viewer) && process.env.EXPO_PUBLIC_TRACKING_ENABLED==='true';
type Target={token:string;device:string;expiresAt:string};
let generation=0;
let queue:Promise<unknown>=Promise.resolve();
export function customerTrackingURL(token:string){return viewer.split('#')[0]+'#'+encodeURIComponent(token);}

async function deviceId(){let id=await SecureStore.getItemAsync('patria_tracking_device');if(!id){id=Crypto.randomUUID();await SecureStore.setItemAsync('patria_tracking_device',id);}return id;}
async function stopNative(){await SecureStore.deleteItemAsync(KEY);if(await Location.hasStartedLocationUpdatesAsync(TASK))await Location.stopLocationUpdatesAsync(TASK);}
export function suspendTracking(){generation++;queue=queue.catch(()=>{}).then(stopNative);return queue;}

async function publish(location:Location.LocationObject){
 if(!trackingConfigured||!cloud)return;
 const encoded=await SecureStore.getItemAsync(KEY);if(!encoded)return;
 const target:Target=JSON.parse(encoded);
 if(Date.parse(target.expiresAt)<=Date.now()){await stopNative();return;}
 if(Date.now()-location.timestamp>120_000||location.coords.accuracy===null||location.coords.accuracy>500)return;
 const {data,error}=await cloud.rpc('patria_tracking_position',{session_token:target.token,device:target.device,
  latitude:location.coords.latitude,longitude:location.coords.longitude,precision_m:location.coords.accuracy,
  captured_at:new Date(location.timestamp).toISOString()});
 if(error)throw error;
 // A late update is never redirected to the next customer.
 if(data===false && await SecureStore.getItemAsync(KEY)===encoded){const result=await cloud.rpc('patria_public_tracking',{link_token:target.token});if(!result.error&&result.data?.status==='ended')await stopNative();}
}
TaskManager.defineTask<{locations:Location.LocationObject[]}>(TASK,async({data,error})=>{
 if(error||!data?.locations?.length)return;
 try{await publish(data.locations[data.locations.length-1]);}catch{ /* No offline GPS queue: old positions must not be replayed. */ }
});

// Called only from the driver's explicit Start action, never on app launch or in demo mode.
export async function requestTrackingPermission(){
 if(!trackingConfigured)return false;
 if(!await Location.hasServicesEnabledAsync())throw Error('Activá la ubicación del teléfono para compartir el recorrido.');
 const foreground=await Location.requestForegroundPermissionsAsync();
 if(!foreground.granted)throw Error('Sin permiso de ubicación no se puede compartir el recorrido.');
 const background=await Location.requestBackgroundPermissionsAsync();
 if(!background.granted)throw Error('Para compartir mientras usás Waze, permití la ubicación también en segundo plano.');
 return true;
}

export function followDelivery(day:string,delivery:string,language:Language='es'):Promise<{status:string;url?:string}>{
 const revision=++generation;
 const run=async()=>{
  if(!trackingConfigured||!cloud)return {status:'unconfigured'};
  const permission=await Location.getBackgroundPermissionsAsync();
  if(!permission.granted){await stopNative();return {status:'permission'};}
  const device=await deviceId();
  const {data,error}=await cloud.rpc('patria_claim_tracking',{business,day,delivery,device});
  if(error)throw error;
  if(revision!==generation)return {status:'superseded'};
  if(!data){await stopNative();return {status:'waiting'};}
  if(!data.writer){await stopNative();return {status:'other'};}
  const old=await SecureStore.getItemAsync(KEY);
  if(old&&JSON.parse(old).token!==data.token)await stopNative();
  await SecureStore.setItemAsync(KEY,JSON.stringify({token:data.token,device,expiresAt:data.expiresAt}),{keychainAccessible:SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY});
  if(revision!==generation){await stopNative();return {status:'superseded'};}
  if(!await Location.hasStartedLocationUpdatesAsync(TASK)){
   await Location.startLocationUpdatesAsync(TASK,{accuracy:Location.Accuracy.Balanced,distanceInterval:15,timeInterval:10000,
    deferredUpdatesInterval:10000,pausesUpdatesAutomatically:false,showsBackgroundLocationIndicator:true,
    foregroundService:{notificationTitle:'Patria Delivery',notificationBody:translate(language,'Compartiendo ubicación con la entrega actual'),killServiceOnDestroy:true}});
  }
  if(revision!==generation){await stopNative();return {status:'superseded'};}
  // The background task delivers the first fresh position. Don't upload cached GPS.
  return {status:'active',url:customerTrackingURL(data.token)};
 };
 const result=queue.catch(()=>{}).then(run);
 queue=result;
 return result;
}
