export function required(name:string){const value=Deno.env.get(name);if(!value)throw Error('Missing server setting: '+name);return value;}
export async function rpc(name:string,args:Record<string,unknown>){
 const root=required('SUPABASE_URL');const keys=Deno.env.get('SUPABASE_SECRET_KEYS');const key=keys?JSON.parse(keys).default:required('SUPABASE_SERVICE_ROLE_KEY');if(!key)throw Error('Missing server API key');
 const response=await fetch(root+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('SERVER_DATABASE_ERROR');return response.status===204?null:response.json();
}
export const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
