export type Job={id:string;claim_id:string;recipient:string;customer_name:string;language:'es'|'he'|'en';stage:'way'|'next'|'done';tracking_token:string|null};
export type Config={mode:'disabled'|'test'|'live';business:string;phoneId:string;token:string;apiVersion:string;viewerURL:string;allowlist:string[];templates:Record<Job['stage'],string>;languages:Record<Job['language'],string>};
export interface Store{claim():Promise<Job|null>;preflight(job:Job):Promise<boolean>;finish(job:Job,status:string,providerId:string|null,code:string|null):Promise<void>;}
const digits=(value:string)=>value.replace(/^\+/,'');
export function templatePayload(job:Job,config:Config){
 if(!/^\+?[1-9]\d{7,14}$/.test(job.recipient))throw Error('INVALID_PHONE');
 if(!config.templates[job.stage]||!config.languages[job.language])throw Error('TEMPLATE_NOT_CONFIGURED');
 let parameters=[{type:'text',text:job.customer_name}];
 if(job.stage==='way'){
  if(!job.tracking_token)throw Error('TRACKING_MISSING');
  const url=new URL(config.viewerURL);if(url.protocol!=='https:')throw Error('HTTPS_REQUIRED');url.hash=job.tracking_token;
  parameters=[...parameters,{type:'text',text:'15'},{type:'text',text:url.toString()}];
 }
 return {messaging_product:'whatsapp',recipient_type:'individual',to:digits(job.recipient),type:'template',biz_opaque_callback_data:job.claim_id,
  template:{name:config.templates[job.stage],language:{code:config.languages[job.language]},components:[{type:'body',parameters}]}};
}

export async function dispatchOne(config:Config,store:Store,send:typeof fetch=fetch){
 if(config.mode==='disabled')return {status:'disabled'};
 if(!/^\d+$/.test(config.phoneId)||!/^v\d+\.\d+$/.test(config.apiVersion)||!config.token)throw Error('META_NOT_CONFIGURED');
 if(config.mode==='test'&&!config.allowlist.length)throw Error('TEST_RECIPIENT_REQUIRED');
 const job=await store.claim();if(!job)return {status:'empty'};
 if(config.mode==='test'&&!config.allowlist.map(digits).includes(digits(job.recipient))){await store.finish(job,'failed',null,'TEST_RECIPIENT_NOT_ALLOWED');return {status:'blocked'};}
 let payload;
 try{payload=templatePayload(job,config);}catch(error){await store.finish(job,'failed',null,(error as Error).message);return {status:'blocked'};}
 if(!await store.preflight(job)){await store.finish(job,'cancelled',null,'NO_LONGER_CURRENT');return {status:'cancelled'};}
 let result:{status:string;providerId:string|null;code:string|null};
 try{
  const response=await send(`https://graph.facebook.com/${config.apiVersion}/${config.phoneId}/messages`,{method:'POST',headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  const body=await response.json();
  if(response.ok&&typeof body.messages?.[0]?.id==='string')result={status:'accepted',providerId:body.messages[0].id,code:null};
  else if(response.status>=400&&response.status<500&&body.error)result={status:'failed',providerId:null,code:'META_'+String(body.error.code||response.status)};
  else result={status:'unknown',providerId:null,code:'ACK_UNKNOWN'};
 }catch{result={status:'unknown',providerId:null,code:'ACK_UNKNOWN'};}
 // Keep database failures outside the network catch. A sent message must never be auto-retried.
 await store.finish(job,result.status,result.providerId,result.code);
 return {status:result.status};
}

export async function validSignature(body:string,signature:string|null,secret:string){
 if(!secret||!signature||!/^sha256=[0-9a-f]{64}$/i.test(signature))return false;
 const encoder=new TextEncoder();const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const mac=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(body)));let difference=0;
 for(let i=0;i<mac.length;i++)difference|=mac[i]^parseInt(signature.slice(7+i*2,9+i*2),16);
 return difference===0;
}
export function receipts(payload:any,phoneId:string){
 const result:{attemptId:string|null;messageId:string;status:string;at:string;code:string|null}[]=[];
 for(const entry of payload?.entry||[])for(const change of entry.changes||[]){
  const value=change.value;if(value?.metadata?.phone_number_id!==phoneId)continue;
  for(const receipt of value.statuses||[]){
   if(typeof receipt.id!=='string'||!['sent','delivered','read','failed'].includes(receipt.status))continue;
   const timestamp=Number(receipt.timestamp)*1000;if(!Number.isFinite(timestamp))continue;
   const correlation=receipt.biz_opaque_callback_data;
   result.push({attemptId:typeof correlation==='string'&&/^[0-9a-f-]{36}$/i.test(correlation)?correlation:null,messageId:receipt.id,status:receipt.status,at:new Date(timestamp).toISOString(),code:receipt.errors?.[0]?.code?String(receipt.errors[0].code):null});
  }
 }
 return result;
}
