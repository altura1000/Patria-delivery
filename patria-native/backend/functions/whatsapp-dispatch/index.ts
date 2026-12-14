import {dispatchOne,type Config} from '../_shared/whatsapp.ts';
import {required,rpc,json} from '../_shared/runtime.ts';
Deno.serve(async(request:Request)=>{
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const secret=Deno.env.get('PATRIA_DISPATCH_SECRET');
 if(!secret||request.headers.get('authorization')!=='Bearer '+secret)return json({error:'Unauthorized'},401);
 try{
  const mode=Deno.env.get('WHATSAPP_SEND_MODE')||'disabled';
  if(mode==='disabled')return json({status:'disabled'});
  if(!['test','live'].includes(mode))return json({error:'Invalid mode'},503);
  const business=required('PATRIA_BUSINESS_ID');
  const config:Config={mode:mode as Config['mode'],business,phoneId:required('WHATSAPP_PHONE_NUMBER_ID'),token:required('WHATSAPP_ACCESS_TOKEN'),apiVersion:required('WHATSAPP_API_VERSION'),viewerURL:required('PATRIA_TRACKING_VIEWER_URL'),allowlist:(Deno.env.get('WHATSAPP_TEST_NUMBERS')||'').split(',').map(v=>v.trim()).filter(Boolean),templates:{way:required('WHATSAPP_TEMPLATE_WAY'),next:required('WHATSAPP_TEMPLATE_NEXT'),done:required('WHATSAPP_TEMPLATE_DONE')},languages:{es:required('WHATSAPP_LANGUAGE_ES'),he:required('WHATSAPP_LANGUAGE_HE'),en:required('WHATSAPP_LANGUAGE_EN')}};
  const statuses=[];
  for(let i=0;i<3;i++){
   const result=await dispatchOne(config,{claim:()=>rpc('patria_wa_claim',{business}),preflight:job=>rpc('patria_wa_preflight',{job_id:job.id,claim:job.claim_id}),finish:(job,status,id,code)=>rpc('patria_wa_finish',{job_id:job.id,claim:job.claim_id,result_status:status,message_id:id,failure_code:code})});
   statuses.push(result.status);if(result.status==='empty')break;
  }
  return json({statuses});
 }catch{return json({error:'Dispatch needs attention; uncertain messages are not resent automatically.'},503);}
});
