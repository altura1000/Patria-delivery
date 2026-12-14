import {validSignature,receipts} from '../_shared/whatsapp.ts';
import {required,rpc,json} from '../_shared/runtime.ts';
Deno.serve(async(request:Request)=>{
 const verify=Deno.env.get('WHATSAPP_VERIFY_TOKEN');
 if(request.method==='GET'){
  const url=new URL(request.url);
  return verify&&url.searchParams.get('hub.mode')==='subscribe'&&url.searchParams.get('hub.verify_token')===verify
    ? new Response(url.searchParams.get('hub.challenge')||'',{headers:{'Cache-Control':'no-store'}}):json({error:'Forbidden'},403);
 }
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(Number(request.headers.get('content-length')||0)>1048576)return json({error:'Payload too large'},413);
 try{
  const raw=await request.text();if(raw.length>1048576)return json({error:'Payload too large'},413);
  if(!await validSignature(raw,request.headers.get('x-hub-signature-256'),required('WHATSAPP_APP_SECRET')))return json({error:'Forbidden'},403);
  const business=required('PATRIA_BUSINESS_ID');
  for(const receipt of receipts(JSON.parse(raw),required('WHATSAPP_PHONE_NUMBER_ID'))){
   await rpc('patria_wa_receipt',{business,attempt:receipt.attemptId,message_id:receipt.messageId,receipt_status:receipt.status,receipt_at:receipt.at,failure_code:receipt.code});
  }
  return json({received:true});
 }catch{return json({error:'Webhook processing failed'},503);}
});
