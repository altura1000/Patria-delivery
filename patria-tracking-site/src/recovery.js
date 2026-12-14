import {createClient} from '@supabase/supabase-js';
const message=document.getElementById('message'),form=document.getElementById('form'),button=document.getElementById('save');
const password=document.getElementById('password'),confirm=document.getElementById('confirm');
const supabase=createClient('https://mwjvwhvnkffbbgibeokd.supabase.co','sb_publishable_Q13m7Zxz7ifqSjfK_Ls2SA_wcF1KuVR',{auth:{persistSession:false,detectSessionInUrl:false,autoRefreshToken:false}});
const params=new URLSearchParams(location.hash.slice(1));
// Never keep the recovery credentials in history, persistent storage, logs or analytics.
history.replaceState(null,'',location.pathname);
let ready=false;
async function start(){
 try{
  if(params.get('type')!=='recovery'||!params.get('access_token')||!params.get('refresh_token'))throw Error('invalid');
  const tokens={access_token:params.get('access_token'),refresh_token:params.get('refresh_token')};
  for(const key of [...params.keys()])params.delete(key);
  const session=await supabase.auth.setSession(tokens);if(session.error)throw session.error;
  const user=await supabase.auth.getUser();if(user.error||!user.data.user)throw Error('invalid');
  document.getElementById('account').textContent='Cuenta: '+user.data.user.email;
  message.textContent='Elegí una contraseña nueva para Patria Delivery.';form.hidden=false;ready=true;
 }catch{message.textContent='El enlace no es válido o venció. Pedí un nuevo correo de recuperación y abrí el enlace más reciente.';}
}
form.addEventListener('submit',async event=>{
 event.preventDefault();if(!ready||button.disabled)return;
 if(password.value!==confirm.value){message.textContent='Las contraseñas no coinciden. Volvé a escribirlas.';return;}
 button.disabled=true;message.textContent='Guardando…';
 try{
  const result=await supabase.auth.updateUser({password:password.value});
  if(result.error){message.textContent=result.error.code==='same_password'?'Elegí una contraseña diferente de la anterior.':result.error.code==='weak_password'?'Elegí una contraseña más larga y difícil de adivinar.':'No se pudo guardar. Revisá tu conexión o solicitá un enlace nuevo.';return;}
  password.value='';confirm.value='';ready=false;form.hidden=true;
  message.textContent='Contraseña guardada. Abrí Patria Delivery en el celular e ingresá con tu correo y esta nueva contraseña.';
  await supabase.auth.signOut({scope:'local'});
 }catch{message.textContent='No pudimos confirmar el cambio. Probá ingresar en la app con la nueva contraseña antes de volver a cambiarla.';}
 finally{button.disabled=false;}
});
void start();
